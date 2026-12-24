import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  capturePaymentWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { captureDeliveredCash } from "../../src/lib/cod-capture"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { runUndoCapture } from "../../src/lib/undo-capture"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CatalogFixture } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { sentWith } from "../helpers/ses"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// A parcel's cash (ADR 0171), on the booted backend: what the courier collects at the door is what the
// store records as paid, and nothing is recorded that nobody paid. An edit, a crash, a press in Admin
// and the operator's script can each part the two.

const HOUR = 3_600_000
const DAY = 24 * HOUR

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "parcel-cash",
  testSuite: ({ api, getContainer }) => {
    describe("the cash of a parcel", () => {
      let container: MedusaContainer
      let fixture: CatalogFixture
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let errors: jest.SpyInstance
      let restoreClock: () => void
      let later = 0

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + later))
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        const storefront = { "x-publishable-api-key": String(publishableKey) }
        const admin = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const regionId = regions[0]!.id
        const place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin, storefront, fixture, place })
      })

      beforeEach(() => {
        later = 0
        errors.mockClear()
      })
      afterEach(() => eventsHaveRun())
      afterAll(() => {
        restoreClock()
        errors.mockRestore()
      })

      /** What the store has reported to the operator since the case began. */
      const reports = () => errors.mock.calls.map(([line]) => String(line))
      /** A cash order of this many of one piece at ₹1,499: ₹1,598 for one, ₹2,998 for two. */
      const ordered = async (quantity = 1) =>
        desk.placedCod({ lines: [{ piece: await desk.piece(), quantity }] })
      const rowOf = async (orderId: string, ...fields: string[]) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields,
          filters: { id: orderId },
        })
        return data[0] as any
      }
      const shippedEmail = async (orderId: string) => {
        const { customer } = await rowOf(orderId, "customer.email")
        const [sent] = await sentWith(customer.email, "order-shipped")
        return sent?.text ?? ""
      }
      const delivered = async (orderId: string) => {
        const parcel = await desk.shipped(orderId)
        await desk.scanned(parcel.awb, "PICKED UP")
        await desk.scanned(parcel.awb, "DELIVERED")
        return parcel
      }

      describe("of an order edited before it", () => {
        /** Edit order's number confirmed while one of Medusa's writes on a payment fails, and again. */
        const editedWhileFailing = async (orderId: string, quantity: number, write: string) => {
          const { items } = await rowOf(orderId, "items.id")
          const edit = `/admin/order-edits/${orderId}`
          await operator.pressed("/admin/order-edits", { order_id: orderId })
          await operator.pressed(`${edit}/items/item/${items[0].id}`, { quantity })
          const payments = container.resolve(Modules.PAYMENT) as unknown as Record<string, any>
          const failing = jest
            .spyOn(payments, write)
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          const first = await operator.press(`${edit}/confirm`)
          failing.mockRestore()
          // The operator presses again, which goes through or finds nothing left to confirm.
          const second = await operator.press(`${edit}/confirm`)
          return [first.status, second.status]
        }

        it("is what the courier collects, though the edit's Confirm was cut short before it had asked for the new amount", async () => {
          for (const [from, to, total] of [
            [2, 1, 1499],
            [1, 2, 3097],
          ] as const) {
            // Medusa only logs the second of the two, and answers that all is well.
            for (const [write, answered] of [
              ["createPaymentCollections", 500],
              ["cancelPayment", 200],
            ] as const) {
              const orderId = await ordered(from)
              const [first] = await editedWhileFailing(orderId, to, write)
              expect(first).toBe(answered)
              errors.mockClear()
              // What the shopper reads until the parcel leaves.
              expect((await desk.pageOf(orderId)).totals.total_paise).toBe(total * 100)

              await delivered(orderId)
              expect(await desk.parcelsOf(orderId)).toEqual([
                expect.stringMatching(new RegExp(`COD ${total} NEW$`)),
              ])
              expect(await desk.documentsOf(orderId)).toEqual([`invoice issued ${total} cod`])
              const amount = `₹${total.toLocaleString("en-IN")}`
              expect(await shippedEmail(orderId)).toContain(`Please keep ${amount} ready`)
              expect((await desk.pageOf(orderId)).totals.total_paise).toBe(total * 100)
              expect(await operator.moneyOf(orderId)).toMatchObject({
                ...{ recorded: [`capture ${total}`], outstanding: 0 },
              })
              expect(reports()).toEqual([])
            }
          }
        })

        it("is what the courier collects, though somebody had captured the first amount before the edit and undo-capture took it back", async () => {
          const orderId = await ordered()
          const { payment_collections } = await rowOf(orderId, "payment_collections.payments.id")
          const payment_id = payment_collections[0].payments[0].id
          await capturePaymentWorkflow(container).run({ input: { payment_id } })
          await eventsHaveRun()
          await operator.edited(orderId, { quantity: 2 })
          await runUndoCapture(container, orderId)

          await delivered(orderId)
          expect(await desk.parcelsOf(orderId)).toEqual([expect.stringMatching(/COD 3097 NEW$/)])
          expect((await desk.pageOf(orderId)).totals.total_paise).toBe(309_700)
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ recorded: ["capture 3097"], outstanding: 0 },
          })
        })
      })

      it("is recorded by the next try when the first one's answer was lost, and Medusa took its own half of it back", async () => {
        const orderId = await ordered(2)
        const { awb, fulfilment } = await desk.shipped(orderId)
        await desk.scanned(awb, "PICKED UP")
        // The write of the payment is done, and its answer never comes: Medusa deletes the capture.
        const payments = container.resolve(Modules.PAYMENT) as unknown as {
          paymentService_: { update: (...asked: unknown[]) => Promise<unknown> }
        }
        const update = payments.paymentService_.update.bind(payments.paymentService_)
        const losing = jest
          .spyOn(payments.paymentService_, "update")
          .mockImplementationOnce(async (...asked) => {
            await update(...asked)
            throw new Error("Connection terminated unexpectedly")
          })
        await desk.scanned(awb, "DELIVERED")
        losing.mockRestore()

        await captureDeliveredCash(container, fulfilment)
        expect(await operator.moneyOf(orderId)).toMatchObject({
          ...{ recorded: ["capture 2998"], outstanding: 0 },
          payments: ["cod_cod 2998 captured"],
        })
        await captureDeliveredCash(container, fulfilment)
        expect((await operator.moneyOf(orderId)).recorded).toEqual(["capture 2998"])
      })

      describe("that nobody paid", () => {
        const mark = (orderId: string, fulfilment: string, as: string) =>
          operator.press(`/admin/orders/${orderId}/fulfillments/${fulfilment}/${as}`, {
            ...(as === "shipments" && { items: [], labels: [] }),
          })

        it("isn't recorded for a parcel that came back to the warehouse, whoever says that it was delivered", async () => {
          const orderId = await ordered()
          const { awb, fulfilment } = await desk.shipped(orderId)
          await desk.scanned(awb, "PICKED UP")
          await desk.scanned(awb, "RTO DELIVERED")
          const none = { recorded: [], outstanding: 1598, payments: ["cod_cod 1598"] }

          expect(await mark(orderId, fulfilment, "mark-as-delivered")).toMatchObject({
            status: 400,
            data: {
              message:
                "Nothing was saved. The courier brought this parcel back to the warehouse, so it wasn't delivered. Press Receive the parcel under Order operations, if its pieces aren't in yet.",
            },
          })
          expect(await operator.moneyOf(orderId)).toMatchObject(none)

          // One that somebody had marked before the store refused it.
          await markOrderFulfillmentAsDeliveredWorkflow(container).run({
            input: { orderId, fulfillmentId: fulfilment },
          })
          await eventsHaveRun()
          later = 4 * HOUR
          await runFollowUpJob(container)
          expect(await (await operator.capturePayment(orderId))()).toMatchObject({
            status: 400,
            data: {
              message: expect.stringMatching(
                /^Order #\d+'s parcel came back to the warehouse, so the courier collected no cash for it\. Press Receive the parcel/
              ),
            },
          })
          expect(await operator.moneyOf(orderId)).toMatchObject(none)
        })

        it("isn't recorded for a parcel that hasn't left: Mark as delivered waits until it is marked as shipped", async () => {
          const orderId = await ordered()
          const { fulfilment } = await desk.shipped(orderId)

          expect(await mark(orderId, fulfilment, "mark-as-delivered")).toMatchObject({
            status: 400,
            data: {
              message:
                "Nothing was saved. This parcel hasn't left yet, as far as the store knows. If the courier has delivered it, press Mark as shipped first, and then Mark as delivered.",
            },
          })
          expect((await operator.moneyOf(orderId)).recorded).toEqual([])

          const { items } = await rowOf(orderId, "items.id")
          const shipments = `/admin/orders/${orderId}/fulfillments/${fulfilment}/shipments`
          await operator.pressed(shipments, {
            ...{ items: [{ id: items[0].id, quantity: 1 }], labels: [] },
          })
          expect((await mark(orderId, fulfilment, "mark-as-delivered")).status).toBe(200)
          expect((await operator.moneyOf(orderId)).recorded).toEqual(["capture 1598"])
        })

        it("is taken back by undo-capture when a hand marked the parcel as delivered and the courier hadn't, and recorded once when it then arrives", async () => {
          const orderId = await ordered()
          const { awb, fulfilment } = await desk.shipped(orderId)
          await desk.scanned(awb, "PICKED UP")
          expect((await mark(orderId, fulfilment, "mark-as-delivered")).status).toBe(200)
          expect((await operator.moneyOf(orderId)).recorded).toEqual(["capture 1598"])

          expect(await runUndoCapture(container, orderId)).toBe(
            "took back the cash it recorded as paid: Admin's Mark as delivered had said that the parcel arrived, and the courier hasn't"
          )
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ recorded: [], outstanding: 1598, payments: ["cod_cod 1598"] },
          })
          const onItsWay = await rowOf(
            orderId,
            "fulfillments.delivered_at",
            "items.detail.delivered_quantity"
          )
          expect(onItsWay.fulfillments[0].delivered_at).toBeNull()
          expect(Number(onItsWay.items[0].detail.delivered_quantity)).toBe(0)

          await desk.scanned(awb, "DELIVERED")
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ recorded: ["capture 1598"], outstanding: 0 },
          })
          await expect(runUndoCapture(container, orderId)).rejects.toThrow(
            `Order ${orderId} has a parcel that was delivered, so its cash was collected`
          )
        })

        it("leaves its credit note missing no longer when undo-capture comes days after the parcel was received", async () => {
          const orderId = await ordered()
          const { awb } = await delivered(orderId)
          await desk.scanned(awb, "RTO DELIVERED")
          const back = { goes: [1], locationId: fixture.warehouse_id, reason: "rto" }
          await operator.returned(orderId, back)
          expect(await desk.documentsOf(orderId)).toEqual(["invoice issued 1598 cod"])

          later = 5 * DAY
          await runUndoCapture(container, orderId)
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 1598 cod",
            "credit_note issued 1598 rto",
          ])
          expect((await operator.moneyOf(orderId)).recorded).toEqual([])
        })
      })
    })
  },
})
