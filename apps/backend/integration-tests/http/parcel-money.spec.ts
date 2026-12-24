import { OrderViewResponse } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  FulfillmentWorkflowEvents,
  Modules,
} from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { captureDeliveredCash } from "../../src/lib/cod-capture"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { correctEveryTaxDocument } from "../../src/lib/tax-corrections"
import { runUndoCapture } from "../../src/lib/undo-capture"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { ShiprocketError, shiprocketClient } from "../../src/modules/shiprocket/client"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CatalogFixture } from "../helpers/catalog"
import { eventsHaveRun, loseEvents } from "../helpers/events"
import { holdLock } from "../helpers/locks"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, shipOrder, type DeliveryPin, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { runScript } from "../helpers/script"
import { sentWith } from "../helpers/ses"
import { courierScan, readCourierOrder, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(300_000)

// The money of an order and of its parcel (ADR 0192), on the booted backend: what the courier
// collects, plus what the store holds for the order, is what the order comes to, and the shopper's
// page, the invoice and the parcel say so alike. The operator's own presses in Admin are what makes
// the two part.

const KOLKATA = "700029"
/** The fake Shiprocket fails the first AWB request of every shipment to this PIN code. */
const PUNE = "411001"
const HOUR = 3_600_000

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "parcel-money",
  testSuite: ({ api, getContainer, dbConnection, dbConfig }) => {
    describe("the money of an order and its parcel", () => {
      let container: MedusaContainer
      let invoicing: InvoicingModuleService
      let logistics: LogisticsModuleService
      let admin: Record<string, string>
      let storefront: Record<string, string>
      let fixture: CatalogFixture
      let place: OrderPlacer
      let operator: ReturnType<typeof operatorOf>
      let errors: jest.SpyInstance
      let restoreClock: () => void
      let later = 0
      let pieces = 0

      /** A piece of its own for each order, at ₹1,499. */
      const piece = async () => {
        pieces += 1
        return createPiece(container, fixture, {
          handle: `money-piece-${pieces}`,
          title: `Kantha stole ${pieces}`,
          sku: `KANTHA-MNY-${String(pieces).padStart(3, "0")}`,
          price: 1499,
          stocked: 10,
        })
      }
      /** The token header of the account that placed each order. */
      const buyers = new Map<string, Record<string, string>>()

      /** An order of this many of one piece, by an account of its own: ₹1,598 for one, ₹2,998 for two. */
      const placedCod = async (quantity = 1, pin: DeliveryPin = KOLKATA) => {
        const buyer = await accountHolder(api, storefront)
        const orderId = await place.placedCod([{ piece: await piece(), quantity }], pin, buyer)
        buyers.set(orderId, buyer)
        return orderId
      }
      const placedPrepaid = async (quantity = 1, pin: DeliveryPin = KOLKATA) => {
        const buyer = await accountHolder(api, storefront)
        const lines = [{ piece: await piece(), quantity }]
        const { order_id } = await place.placedPrepaid(lines, pin, buyer)
        buyers.set(order_id, buyer)
        return order_id
      }

      /** Create shipment or Resume shipment, whatever it answers, and the message of a refusal. */
      const ship = async (orderId: string) => {
        const { status, data } = await shipOrder(api, admin, orderId, { cod_confirmed: true })
        await eventsHaveRun()
        return { status, message: data?.message as string | undefined }
      }
      const shipped = async (orderId: string) => {
        const { status, message } = await ship(orderId)
        if (status !== 200) throw new Error(`Create shipment answered ${status}: ${message}`)
        const [row] = (await shipmentsOf(orderId)).slice(-1)
        return { awb: row!.awb!, fulfilment: row!.fulfillment_id! }
      }
      const shipmentsOf = (orderId: string) =>
        logistics.listShipments({ order_id: orderId }, { order: { created_at: "ASC" } })

      /** Each parcel of the order as Shiprocket holds it, with what its courier collects, in rupees. */
      const parcelsOf = async (orderId: string) => {
        const sent = (await shipmentsOf(orderId)).filter((row) => row.sr_order_id)
        return Promise.all(
          sent.map(async ({ sr_order_id }) => {
            const order = await readCourierOrder(sr_order_id!)
            const worth = Number(order.sub_total) + Number(order.shipping_charges)
            const collects = order.payment_method === "COD" ? worth : 0
            return { method: order.payment_method, collects, worth, status: order.status }
          })
        )
      }

      /** The order's tax documents, the oldest first: `invoice issued 1598 cod`. */
      const documentsOf = async (orderId: string) =>
        (
          await invoicing.listTaxDocuments(
            { order_id: orderId },
            { order: { issued_at: "ASC", seq: "ASC" } }
          )
        ).map((row) =>
          [
            ...[row.kind, row.status, (row.totals?.total_paise ?? 0) / 100],
            row.reason ?? row.payment_method,
          ].join(" ")
        )

      /** What the shopper's page says the order comes to, in rupees, and how it is paid. */
      const pageOf = async (orderId: string) => {
        const headers = { ...storefront, ...buyers.get(orderId) }
        const { data } = await api.get(`/store/customers/me/orders/${orderId}`, { headers })
        const { totals, payment_method, invoice } = OrderViewResponse.parse(data)
        return {
          ...{ total: totals.total_paise / 100, discount: totals.discount_paise / 100 },
          ...{ method: payment_method, invoice: invoice?.number ?? null },
        }
      }

      /** The courier scans the parcel, and Shiprocket's webhook for the scan reaches the store. */
      const scanned = async (awb: string, status: string) => {
        const headers = { "x-api-key": String(process.env.SHIPROCKET_WEBHOOK_TOKEN) }
        await api.post("/webhooks/courier-events", await courierScan(awb, status), { headers })
        await eventsHaveRun()
      }

      /** What the store has reported to the operator since the case began. */
      const reports = () => errors.mock.calls.map(([line]) => String(line))

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + later))
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
        logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const regionId = regions[0]!.id
        place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        fixture = await catalogFixture(container)
      })

      beforeEach(() => {
        later = 0
        razorpay.reset()
        errors.mockClear()
      })

      afterAll(() => {
        restoreClock()
        errors.mockRestore()
      })

      /** An early capture of a cash order, as one made before Admin's button waited for the parcel. */
      const capturedEarly = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.id"],
          filters: { id: orderId },
        })
        const payment_id = String(data[0]?.payment_collections?.[0]?.payments?.[0]?.id)
        await capturePaymentWorkflow(container).run({ input: { payment_id } })
        await eventsHaveRun()
      }

      describe("a parcel whose courier would collect too much or too little", () => {
        /** That the press was refused so, and that nothing was written, issued or booked for it. */
        const refused = async (orderId: string, message: RegExp) => {
          expect(await ship(orderId)).toEqual({
            status: 400,
            message: expect.stringMatching(message),
          })
          expect(await shipmentsOf(orderId)).toEqual([])
          expect(await documentsOf(orderId)).toEqual([])
          const { data } = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
          expect(data).toMatchObject({ cod_confirmed_at: null, action: "create" })
        }

        it("isn't booked for a cash order whose cash already reads as paid", async () => {
          const orderId = await placedCod()
          await capturedEarly(orderId)
          await refused(
            orderId,
            /^Order #\d+ comes to ₹1,598\. The courier would collect ₹1,598, and the store holds ₹1,598 for it already, so it isn't shipped\./
          )
        })

        it("isn't booked for an order paid online while an edit's extra is owed, and leaves as Prepaid once that is marked as paid", async () => {
          const orderId = await placedPrepaid()
          await operator.edited(orderId, { quantity: 2 })
          await refused(
            orderId,
            /^Order #\d+ comes to ₹3,097, and the store holds ₹1,598 for it\. The courier collects nothing for an order paid online, so ₹1,499 would never be paid/
          )

          expect((await (await operator.markAsPaid(orderId))()).status).toBe(200)
          await shipped(orderId)
          expect(await parcelsOf(orderId)).toEqual([
            { method: "Prepaid", collects: 0, worth: 3097, status: "NEW" },
          ])
          expect(await documentsOf(orderId)).toEqual(["invoice issued 3097 razorpay"])
          expect(await pageOf(orderId)).toMatchObject({ total: 3097, method: "razorpay" })
        })

        it("isn't booked for an order paid online whose edit left the shopper owed money, until the refund, which the invoice then leaves out", async () => {
          const orderId = await placedPrepaid(2)
          await operator.edited(orderId, { quantity: 1 })
          await refused(orderId, /Refund the shopper ₹1,499 in Admin, then create the shipment\.$/)

          expect((await operator.refund(orderId, 1499)).status).toBe(200)
          await shipped(orderId)
          expect(await parcelsOf(orderId)).toMatchObject([{ method: "Prepaid", worth: 1499 }])
          // The job looks for missing credit notes from 3 hours on.
          later = 4 * HOUR
          await runFollowUpJob(container)
          await eventsHaveRun()
          expect(await documentsOf(orderId)).toEqual(["invoice issued 1499 razorpay"])
        })

        it("isn't resumed for an order that was refunded in full since its first press failed", async () => {
          const orderId = await placedPrepaid(1, PUNE)
          expect((await ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          expect((await operator.refund(orderId, 1598)).status).toBe(200)
          expect(await ship(orderId)).toEqual({
            status: 400,
            message: expect.stringMatching(
              /^Order #\d+ was refunded, and a refunded order is not shipped$/
            ),
          })
          const [row] = await shipmentsOf(orderId)
          expect(row).toMatchObject({ awb: null, stage: "order_created" })
        })
      })

      it("ships an order paid online of which a part was given back, with an invoice of what is left, and a note for what goes back after it", async () => {
        const orderId = await placedPrepaid()
        expect((await operator.refund(orderId, 200)).status).toBe(200)
        const { awb } = await shipped(orderId)
        expect(await parcelsOf(orderId)).toEqual([
          { method: "Prepaid", collects: 0, worth: 1398, status: "NEW" },
        ])
        const invoice = "invoice issued 1398 razorpay"
        expect(await documentsOf(orderId)).toEqual([invoice])

        await scanned(awb, "PICKED UP")
        await scanned(awb, "DELIVERED")
        expect((await operator.refund(orderId, 200)).status).toBe(200)
        expect(await documentsOf(orderId)).toEqual([invoice, "credit_note issued 200 refund"])
        later = 4 * HOUR
        await runFollowUpJob(container)
        await eventsHaveRun()
        expect(await documentsOf(orderId)).toHaveLength(2)
      })

      describe("a cash order that the operator edited before its parcel", () => {
        const shippedEmails = async (orderId: string) => {
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: ["customer.email"],
            filters: { id: orderId },
          })
          return (await sentWith(String(data[0]?.customer?.email), "order-shipped")).map(
            ({ text }) => text
          )
        }

        it("asks the shopper, the courier and the invoice for one amount, and its cash is recorded by itself", async () => {
          for (const { quantity, total } of [
            { quantity: 1, total: 1499 },
            { quantity: 3, total: 4497 },
          ]) {
            const orderId = await placedCod(2)
            await operator.edited(orderId, { quantity })
            expect(await pageOf(orderId)).toMatchObject({ total, discount: 0, method: "cod" })

            const { awb } = await shipped(orderId)
            expect(await parcelsOf(orderId)).toMatchObject([{ method: "COD", collects: total }])
            expect(await documentsOf(orderId)).toEqual([`invoice issued ${total} cod`])
            await scanned(awb, "PICKED UP")
            const amount = `₹${total.toLocaleString("en-IN")}`
            expect(await shippedEmails(orderId)).toEqual([
              expect.stringContaining(`Please keep ${amount} ready`),
            ])
            await scanned(awb, "DELIVERED")
            expect(await operator.moneyOf(orderId)).toEqual({
              ...{ total, outstanding: 0, recorded: [`capture ${total}`] },
              payments: ["cod_cod 2998 cancelled", `cod_cod ${total} captured`],
            })
            expect(await pageOf(orderId)).toMatchObject({ total, discount: 0 })
          }
          expect(reports()).toEqual([])
        })

        it("has its cash's payment opened by the next press when the first stopped before it, and once", async () => {
          const orderId = await placedCod(2)
          await operator.edited(orderId, { quantity: 1 })
          const stopped = jest
            .spyOn(container.resolve(Modules.PAYMENT), "authorizePaymentSession")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          expect((await ship(orderId)).status).toBe(500)
          stopped.mockRestore()
          expect(await parcelsOf(orderId)).toEqual([])

          await shipped(orderId)
          expect((await operator.moneyOf(orderId)).payments).toEqual([
            "cod_cod 2998 cancelled",
            "cod_cod 1499",
          ])
          expect(await parcelsOf(orderId)).toMatchObject([{ method: "COD", collects: 1499 }])
        })

        it("is booked afresh when the edit came between a failed press and Resume, its first invoice and courier order cancelled", async () => {
          const orderId = await placedCod(2, PUNE)
          expect((await ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          const first = await pageOf(orderId)
          await operator.edited(orderId, { quantity: 1 })
          expect(await pageOf(orderId)).toMatchObject({ total: 1499 })

          // The new courier order fails its first AWB request too, and Resume goes on with that one.
          expect((await ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          const { awb } = await shipped(orderId)
          const rows = await shipmentsOf(orderId)
          expect(rows.map(({ stage }) => stage)).toEqual(["cancelled", "label_ready"])
          expect(rows[1]!.sr_order_ref).toMatch(/^AK-\d+-2$/)
          expect(await parcelsOf(orderId)).toEqual([
            { method: "COD", collects: 2998, worth: 2998, status: "CANCELED" },
            { method: "COD", collects: 1499, worth: 1499, status: "NEW" },
          ])
          expect(await documentsOf(orderId)).toEqual([
            "invoice cancelled 2998 cod",
            "invoice issued 1499 cod",
          ])
          const page = await pageOf(orderId)
          expect(page).toMatchObject({ total: 1499, discount: 0 })
          expect(page.invoice).not.toBe(first.invoice)

          await scanned(awb, "PICKED UP")
          await scanned(awb, "DELIVERED")
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ outstanding: 0, recorded: ["capture 1499"] },
          })
          expect(reports()).toEqual([])
        })

        it("is booked afresh when its parcel was cancelled for the edit", async () => {
          const orderId = await placedCod(1)
          const { fulfilment } = await shipped(orderId)
          await operator.pressed(`/admin/orders/${orderId}/fulfillments/${fulfilment}/cancel`)
          await operator.edited(orderId, { quantity: 2 })
          await shipped(orderId)
          expect(await parcelsOf(orderId)).toMatchObject([
            { collects: 1598, status: "CANCELED" },
            { collects: 3097, status: "NEW" },
          ])
          expect(await documentsOf(orderId)).toEqual([
            "invoice cancelled 1598 cod",
            "invoice issued 3097 cod",
          ])
          expect(await pageOf(orderId)).toMatchObject({ total: 3097 })
        })
      })

      describe("a payment that Admin records", () => {
        /** The cash that the courier collected, whose recording the store missed. */
        const deliveredUnrecorded = async (quantity = 1) => {
          const orderId = await placedCod(quantity)
          const { awb, fulfilment } = await shipped(orderId)
          await scanned(awb, "PICKED UP")
          const found = loseEvents(container, FulfillmentWorkflowEvents.DELIVERY_CREATED)
          const path = `/admin/orders/${orderId}/fulfillments/${fulfilment}/mark-as-delivered`
          await operator.pressed(path).finally(found)
          return { orderId, fulfilment }
        }

        it("is never a cash order's before its parcel is delivered, by Capture payment or by Mark as paid", async () => {
          const refusal = {
            status: 400,
            data: expect.objectContaining({
              message: expect.stringMatching(
                /^Order #\d+ is cash on delivery: the courier collects the cash, and the store records it by itself once the parcel is delivered\. If the shopper wants to pay before that, cancel the order and have them order again online\.$/
              ),
            }),
          }
          const orderId = await placedCod()
          const before = await operator.moneyOf(orderId)
          expect(await (await operator.capturePayment(orderId))()).toMatchObject(refusal)
          const { awb } = await shipped(orderId)
          await scanned(awb, "PICKED UP")
          expect(await (await operator.capturePayment(orderId))()).toMatchObject(refusal)
          await scanned(awb, "RTO DELIVERED")
          expect(await (await operator.capturePayment(orderId))()).toMatchObject({
            status: 400,
            data: {
              message: expect.stringMatching(
                /^Order #\d+'s parcel came back to the warehouse, so the courier collected no cash for it\. Press Receive the parcel under Order operations, if its pieces aren't in yet\.$/
              ),
            },
          })
          expect(await operator.moneyOf(orderId)).toEqual(before)

          // An edit leaves its new total to mark as paid.
          const edited = await placedCod()
          await operator.edited(edited, { quantity: 2 })
          expect(await (await operator.markAsPaid(edited))()).toMatchObject(refusal)
          expect(await operator.moneyOf(edited)).toMatchObject({
            ...{ recorded: [], outstanding: 3097, payments: ["cod_cod 1598 cancelled"] },
          })
        })

        it("is a cash order's once its parcel is delivered, when the store couldn't record it, or the rest of it after a return", async () => {
          const { orderId } = await deliveredUnrecorded()
          expect((await (await operator.capturePayment(orderId))()).status).toBe(200)
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ recorded: ["capture 1598"], outstanding: 0 },
          })

          const { orderId: inPart } = await deliveredUnrecorded(2)
          await operator.returned(inPart, { goes: [1], locationId: fixture.warehouse_id })
          expect((await (await operator.markAsPaid(inPart))()).status).toBe(200)
          expect(await operator.moneyOf(inPart)).toMatchObject({
            ...{ recorded: ["capture 1499"], outstanding: 0 },
          })
        })

        /**
         * Runs the two so that both have come to a call of Medusa's before either goes on from it, if
         * nothing keeps them apart: the first to come waits for the second, for 3 seconds at most.
         */
        const atOnce = async <Service extends object>(
          service: Service,
          method: "listOrderTransactions" | "createPaymentSession",
          runs: readonly (() => Promise<unknown>)[]
        ) => {
          const calls = service as Record<typeof method, (...asked: unknown[]) => Promise<unknown>>
          const call = calls[method].bind(service)
          let come = 0
          let both: () => void = () => {}
          const met = new Promise<void>((resolve) => (both = resolve))
          const spy = jest.spyOn(calls, method).mockImplementation(async (...asked) => {
            // What it reads, it has read before the other goes on.
            const answer = method === "listOrderTransactions" ? await call(...asked) : undefined
            come += 1
            if (come === runs.length) both()
            await Promise.race([met, new Promise((resolve) => setTimeout(resolve, 3_000))])
            return answer ?? call(...asked)
          })
          try {
            await Promise.allSettled(runs.map((run) => run()))
          } finally {
            spy.mockRestore()
          }
        }

        it("is recorded once when Capture payment is pressed as the delivery records the cash, or twice at once", async () => {
          const { orderId, fulfilment } = await deliveredUnrecorded()
          const orders = container.resolve(Modules.ORDER)
          await atOnce(orders, "listOrderTransactions", [
            () => captureDeliveredCash(container, fulfilment),
            await operator.capturePayment(orderId),
          ])
          const { orderId: twice } = await deliveredUnrecorded()
          const capture = await operator.capturePayment(twice)
          await atOnce(orders, "listOrderTransactions", [capture, capture])
          for (const id of [orderId, twice]) {
            expect(await operator.moneyOf(id)).toMatchObject({
              ...{ recorded: ["capture 1598"], outstanding: 0 },
            })
          }
        })

        it("is made and recorded once when Mark as paid is pressed twice at once", async () => {
          const orderId = await placedPrepaid()
          await operator.edited(orderId, { quantity: 2 })
          const markAsPaid = await operator.markAsPaid(orderId)
          const payments = container.resolve(Modules.PAYMENT)
          await atOnce(payments, "createPaymentSession", [markAsPaid, markAsPaid])
          expect(await operator.moneyOf(orderId)).toMatchObject({
            recorded: ["capture 1598", "capture 1499"],
            outstanding: 0,
            payments: ["razorpay_razorpay 1598 captured", "system_default 1499 captured"],
          })
        })

        it("is captured whole or not at all, since Medusa never takes the rest of one that was captured in part", async () => {
          const { orderId } = await deliveredUnrecorded()
          const { data } = await api.get(
            `/admin/orders/${orderId}?fields=*payment_collections.payments`,
            { headers: admin }
          )
          const capture = `/admin/payments/${data.order.payment_collections[0].payments[0].id}/capture`

          expect(await operator.press(capture, { amount: 100 })).toMatchObject({
            status: 400,
            data: {
              message:
                "Nothing was saved. This payment is for ₹1,598, and is captured whole: Medusa never takes the rest of one that was captured in part. Press Capture payment on the order's page.",
            },
          })
          expect((await operator.moneyOf(orderId)).recorded).toEqual([])
          // As Admin sends it.
          expect((await operator.press(capture, { amount: 1598 })).status).toBe(200)
          expect((await operator.moneyOf(orderId)).recorded).toEqual(["capture 1598"])
        })

        it("is opened for exactly what the order owes, and never marked as paid for more than that", async () => {
          const orderId = await placedPrepaid()
          const { data } = await api.get(`/admin/orders/${orderId}?fields=display_id`, {
            headers: admin,
          })
          const number = `order #${data.order.display_id}`
          const open = async (amount: number) => {
            const made = await operator.press("/admin/payment-collections", {
              ...{ order_id: orderId, amount },
            })
            return { status: made.status, said: made.data.message }
          }
          const only =
            "Nothing was saved. A payment is opened for exactly what the order still owes"
          expect(await open(100)).toEqual({
            status: 400,
            said: `${only}, and ${number} owes nothing.`,
          })

          await operator.edited(orderId, { quantity: 2 })
          expect(await open(1498)).toEqual({
            status: 400,
            said: `${only}, and ${number} owes ₹1,499.`,
          })
          // A second one beside the one that Medusa opened for the edit.
          expect(await open(1499)).toEqual({ status: 200, said: undefined })

          expect((await (await operator.markAsPaid(orderId))()).status).toBe(200)
          expect(await (await operator.markAsPaid(orderId))()).toMatchObject({
            status: 400,
            data: {
              message: `Nothing was saved. This payment is for ₹1,499, and ${number} owes nothing now. Reload the page: Admin then shows what is still to be paid.`,
            },
          })
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ recorded: ["capture 1598", "capture 1499"], outstanding: 0 },
          })
        })

        it("is refused in words while another run has the order's payment in hand, and recorded by the next press", async () => {
          const { orderId } = await deliveredUnrecorded()
          const capture = await operator.capturePayment(orderId)
          const release = await holdLock(container, `cod-capture:${orderId}`)
          expect(await capture().finally(release)).toMatchObject({
            status: 400,
            data: {
              message:
                "The store is recording a payment of this order right now. Reload the page in a minute, and press again only if it still shows an outstanding amount.",
            },
          })
          expect((await operator.moneyOf(orderId)).recorded).toEqual([])
          expect((await capture()).status).toBe(200)
        })

        it("is taken back by undo-capture when it was written down twice, and nothing more", async () => {
          const orderId = await placedCod(2)
          const { awb } = await shipped(orderId)
          await scanned(awb, "PICKED UP")
          await scanned(awb, "DELIVERED")
          const orders = container.resolve(Modules.ORDER)
          const [line] = await orders.listOrderTransactions({ order_id: orderId })
          const again = { reference: "capture", reference_id: line!.reference_id!, amount: 2998 }
          await orders.addOrderTransactions([
            { order_id: orderId, currency_code: "inr", ...again } as never,
          ])
          // The order has moved on since: a piece came back.
          await operator.returned(orderId, { goes: [1], locationId: fixture.warehouse_id })
          expect(await operator.moneyOf(orderId)).toMatchObject({ outstanding: -4497 })

          await runScript(dbConfig.clientUrl, "undo-capture", orderId)
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ recorded: ["capture 2998"], outstanding: -1499 },
          })
          await expect(runUndoCapture(container, orderId)).rejects.toThrow(
            `Order ${orderId} has a parcel that was delivered, so its cash was collected`
          )
        })
      })

      it("tells the operator of a parcel that came back after a scan said delivered, whose cash undo-capture then takes back, so its return is that of an unpaid order", async () => {
        const orderId = await placedCod()
        const { awb } = await shipped(orderId)
        await scanned(awb, "PICKED UP")
        await scanned(awb, "DELIVERED")
        expect((await operator.moneyOf(orderId)).recorded).toEqual(["capture 1598"])
        errors.mockClear()
        await scanned(awb, "RTO DELIVERED")
        await scanned(awb, "RTO DELIVERED")
        expect(reports()).toEqual([
          `delivered_then_returned order_id=${orderId} awb=${awb} cause=The courier brought the parcel back to the warehouse after it had said delivered`,
        ])

        await runUndoCapture(container, orderId)
        const money = { recorded: [], outstanding: 1598, payments: ["cod_cod 1598"] }
        expect(await operator.moneyOf(orderId)).toMatchObject(money)
        // The job, which records the cash of a delivered parcel from 3 hours on, has none to record.
        later = 4 * HOUR
        await runFollowUpJob(container)
        expect(await operator.moneyOf(orderId)).toMatchObject(money)
        later = 0

        const back = { goes: [1], locationId: fixture.warehouse_id, reason: "rto" }
        await operator.returned(orderId, back)
        expect(await documentsOf(orderId)).toEqual([
          "invoice issued 1598 cod",
          "credit_note issued 1598 rto",
        ])
        expect((await operator.moneyOf(orderId)).recorded).toEqual([])
      })

      it("credits each go of an unpaid return that the operator receives in two, once", async () => {
        const orderId = await placedCod(2)
        const { awb } = await shipped(orderId)
        await scanned(awb, "PICKED UP")
        await scanned(awb, "RTO DELIVERED")
        const back = { goes: [1, 1], locationId: fixture.warehouse_id, reason: "rto" }
        await operator.returned(orderId, back)
        const documents = [
          "invoice issued 2998 cod",
          "credit_note issued 1499 rto",
          "credit_note issued 1499 rto",
        ]
        expect(await documentsOf(orderId)).toEqual(documents)
        await correctEveryTaxDocument(container, orderId)
        expect(await documentsOf(orderId)).toEqual(documents)
      })

      describe("an order that Shiprocket already holds under the reference", () => {
        const TAKEN = new ShiprocketError("refused", "The order id has already been taken.")
        /** The next order placed takes this number: the fake keeps every order of this run. */
        const nextNumber = (number: number) =>
          dbConnection.raw(`alter sequence order_display_id_seq restart with ${number}`)

        it("is taken when it is this booking, whose answer was lost", async () => {
          await nextNumber(7001)
          const orderId = await placedCod()
          const courier = shiprocketClient()
          const create = courier.createOrder.bind(courier)
          const lost = jest.spyOn(courier, "createOrder").mockImplementationOnce(async (order) => {
            await create(order)
            throw new ShiprocketError("unavailable", "the courier API is unavailable (order)")
          })
          expect((await ship(orderId)).message).toMatch(/^Creating the Shiprocket order failed/)
          lost.mockRejectedValueOnce(TAKEN)
          await shipped(orderId).finally(() => lost.mockRestore())
          expect(await shipmentsOf(orderId)).toMatchObject([{ sr_order_ref: "AK-7001" }])
          expect(await parcelsOf(orderId)).toEqual([
            { method: "COD", collects: 1598, worth: 1598, status: "NEW" },
          ])
        })

        it("is never taken when it is another's, which the operator reads, and the next press books this one", async () => {
          await nextNumber(7002)
          const orderId = await placedCod()
          const courier = shiprocketClient()
          const create = courier.createOrder.bind(courier)
          const taken = jest.spyOn(courier, "createOrder").mockImplementationOnce(async (order) => {
            // The old store's order under the same number.
            await create({
              ...{ ...order, payment_method: "Prepaid", billing_pincode: "400001" },
              ...{ sub_total: 250, shipping_charges: 0 },
            })
            throw TAKEN
          })
          const failure =
            "Creating the Shiprocket order failed: Shiprocket already has another order AK-7002 (Prepaid, ₹250, to PIN code 400001), so this one wasn't booked. Look at that order in Shiprocket, then press Create shipment to book this one as AK-7002-2"
          expect(await ship(orderId)).toEqual({ status: 400, message: `${failure}.` })
          taken.mockRestore()
          expect(await parcelsOf(orderId)).toEqual([])
          const { data } = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
          expect(data).toMatchObject({ action: "create", shipment: { last_error: failure } })

          await shipped(orderId)
          expect((await shipmentsOf(orderId)).at(-1)).toMatchObject({ sr_order_ref: "AK-7002-2" })
          expect(await parcelsOf(orderId)).toEqual([
            { method: "COD", collects: 1598, worth: 1598, status: "NEW" },
          ])
          expect(await documentsOf(orderId)).toHaveLength(1)
        })
      })
    })
  },
})
