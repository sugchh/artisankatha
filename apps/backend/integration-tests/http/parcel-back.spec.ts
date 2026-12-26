import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { beginReturnOrderWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { openChangeOf } from "../../src/lib/open-changes"
import { runUndoCapture } from "../../src/lib/undo-capture"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CatalogFixture, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { holdLock } from "../helpers/locks"
import { operatorOf } from "../helpers/operator"
import { orderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// A parcel that the courier brought back to the warehouse, taken in again from Order operations (ADR
// 0192), on the booted backend: Receive the parcel opens Medusa's own return, and Medusa's own Receive
// items finishes it. Admin's Create return is grey for such a parcel, since none of it was delivered.

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "parcel-back",
  testSuite: ({ api, getContainer }) => {
    describe("a parcel that came back to the warehouse", () => {
      let container: MedusaContainer
      let fixture: CatalogFixture
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let headers: Record<string, string>
      let sentry: ReturnType<typeof recordSentry>
      let restoreClock: () => void = () => {}
      let later = 0

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + later))
        sentry = recordSentry()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        const storefront = { "x-publishable-api-key": String(publishableKey) }
        headers = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin: headers })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const regionId = regions[0]!.id
        const place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin: headers, storefront, fixture, place })
      })
      beforeEach(() => {
        later = 0
        razorpay.reset()
      })
      afterEach(() => eventsHaveRun())
      afterAll(async () => {
        restoreClock()
        await sentry.close()
      })

      type Way = "cod" | "online"
      /** An order whose parcel left and came back. Its piece, for the count in stock. */
      const cameBack = async (way: Way, quantity = 1) => {
        const piece = await desk.piece()
        const lines = [{ piece, quantity }]
        const id =
          way === "cod" ? await desk.placedCod({ lines }) : await desk.placedPrepaid({ lines })
        const { awb, fulfilment } = await desk.shipped(id)
        await desk.scanned(awb, "PICKED UP")
        await desk.scanned(awb, "RTO DELIVERED")
        return { id, piece, awb, fulfilment }
      }

      /** What Order operations says is to be received. */
      const toReceive = async (orderId: string) =>
        (await api.get(`/admin/orders/${orderId}/shipments`, { headers })).data.came_back
      const pressReceive = async (orderId: string) => {
        const { status, data } = await operator.press(`/admin/orders/${orderId}/parcel-return`)
        return { status, id: data.return_id as string, said: data.message as string | undefined }
      }
      const returnsOf = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "return",
          fields: ["id", "status", "items.quantity", "items.reason.value"],
          filters: { order_id: orderId },
        })
        return data as any[]
      }
      /** Medusa's Receive items as its page sends it: so many whole, and so many damaged. */
      const received = async (returnId: string, whole: number, damaged = 0) => {
        const path = `/admin/returns/${returnId}`
        const [{ id }] = (await operator.pressed(`${path}/receive`)).order.items
        if (whole > 0) {
          await operator.pressed(`${path}/receive-items`, { items: [{ id, quantity: whole }] })
        }
        if (damaged > 0) {
          await operator.pressed(`${path}/dismiss-items`, { items: [{ id, quantity: damaged }] })
        }
        await operator.pressed(`${path}/receive/confirm`)
      }
      const stockOf = async (piece: CreatedPiece) => {
        const [level] = await container
          .resolve(Modules.INVENTORY)
          .listInventoryLevels({ inventory_item_id: piece.inventory_item_id })
        return Number(level!.stocked_quantity)
      }

      it("is received by one press and Medusa's own form: a cash order's pieces are in stock again, nobody owes anything, and one credit note says why", async () => {
        const { id, piece } = await cameBack("cod", 3)
        expect(await stockOf(piece)).toBe(7)
        expect(await toReceive(id)).toEqual({ pieces: 3 })

        const pressed = await pressReceive(id)
        expect(pressed.status).toBe(200)
        expect(await returnsOf(id)).toEqual([
          {
            ...{ id: pressed.id, status: "requested" },
            items: [expect.objectContaining({ quantity: 3, reason: { value: "rto" } })],
          },
        ])
        // It waits for its pieces, and a second tab goes on with the same return.
        expect(await toReceive(id)).toEqual({ pieces: 3 })
        expect(await pressReceive(id)).toMatchObject({ status: 200, id: pressed.id })

        await received(pressed.id, 2, 1)
        expect(await stockOf(piece)).toBe(9)
        expect(await desk.documentsOf(id)).toEqual([
          "invoice issued 4497 cod",
          "credit_note issued 4497 rto",
        ])
        expect(await operator.moneyOf(id)).toMatchObject({ recorded: [], outstanding: 0 })
        expect(await toReceive(id)).toBeUndefined()
        expect(await pressReceive(id)).toMatchObject({
          status: 400,
          said: expect.stringMatching(
            /^Nothing was opened\. Order #\d+ has no parcel that came back/
          ),
        })
        expect(await returnsOf(id)).toHaveLength(1)
      })

      it("of an order paid online is received the same way, and the shopper then gets the whole payment back once, with one credit note", async () => {
        const { id, piece } = await cameBack("online")
        const pressed = await pressReceive(id)
        await received(pressed.id, 1)
        expect(await stockOf(piece)).toBe(10)

        expect((await operator.refund(id, 1598)).status).toBe(200)
        expect(await desk.documentsOf(id)).toEqual([
          "invoice issued 1598 razorpay",
          "credit_note issued 1598 rto",
        ])
        expect((await operator.moneyOf(id)).recorded).toEqual(["capture 1598", "refund -1598"])
      })

      it("is received though its shopper has had the whole payment back already, with no second credit note and nothing more to refund", async () => {
        const { id, piece } = await cameBack("online")
        expect((await operator.refund(id, 1598)).status).toBe(200)
        expect(await toReceive(id)).toEqual({ pieces: 1 })
        const pressed = await pressReceive(id)
        await received(pressed.id, 1)
        expect(await stockOf(piece)).toBe(10)
        expect(await toReceive(id)).toBeUndefined()

        expect((await operator.refund(id, 1499)).status).toBe(400)
        expect(await desk.documentsOf(id)).toEqual([
          "invoice issued 1598 razorpay",
          expect.stringMatching(/^credit_note issued 1598 /),
        ])
        expect((await operator.moneyOf(id)).recorded).toEqual(["capture 1598", "refund -1598"])
      })

      it("has one return, though two tabs press at once", async () => {
        const { id } = await cameBack("cod")
        const presses = await Promise.all([pressReceive(id), pressReceive(id)])
        expect(presses.map(({ status }) => status)).toEqual([200, 200])
        const returns = await returnsOf(id)
        expect(returns).toHaveLength(1)
        expect(presses.map((press) => press.id)).toEqual([returns[0].id, returns[0].id])
      })

      it("is received in two goes when some of its pieces are found later", async () => {
        const { id, piece } = await cameBack("cod", 2)
        const pressed = await pressReceive(id)
        await received(pressed.id, 1)
        expect(await toReceive(id)).toEqual({ pieces: 1 })
        expect(await pressReceive(id)).toMatchObject({ status: 200, id: pressed.id })
        await received(pressed.id, 1)
        expect(await stockOf(piece)).toBe(10)
        expect(await toReceive(id)).toBeUndefined()
        expect(await desk.documentsOf(id)).toEqual([
          "invoice issued 2998 cod",
          "credit_note issued 1499 rto",
          "credit_note issued 1499 rto",
        ])
      })

      it("isn't received once more when it is in, in one go or in two, also from another tab beside the Save, so its refund goes", async () => {
        const isIn = {
          status: 400,
          data: { message: "This return is received already. Nothing is left to do for it." },
        }
        for (const goes of [[2], [1, 1]]) {
          const { id } = await cameBack("online", 2)
          const pressed = await pressReceive(id)
          for (const go of goes) await received(pressed.id, go)
          expect(await operator.press(`/admin/returns/${pressed.id}/receive`)).toMatchObject(isIn)
          expect(await openChangeOf(container, id)).toBeNull()
          expect((await operator.refund(id, 2998)).status).toBe(200)
        }

        const { id } = await cameBack("online")
        const path = `/admin/returns/${(await pressReceive(id)).id}/receive`
        const { order } = await operator.pressed(path)
        const whole = { items: [{ id: order.items[0].id, quantity: 1 }] }
        await operator.pressed(`${path}-items`, whole)
        // Both wait for the lock. Whichever is first, nothing is left open.
        const release = await holdLock(container, `order-refunds:${id}`)
        const save = operator.press(`${path}/confirm`)
        const again = new Promise((later) => setTimeout(later, 300)).then(() =>
          operator.press(path)
        )
        await new Promise((later) => setTimeout(later, 900))
        await release()
        const answers = await Promise.all([save, again])
        expect(answers.map(({ status }) => status)).toEqual([200, 400])
        expect(await openChangeOf(container, id)).toBeNull()
      })

      it("waits while the order has an edit open or a refund under way, and says so", async () => {
        const { id } = await cameBack("online")
        await operator.pressed("/admin/order-edits", { order_id: id })
        expect(await pressReceive(id)).toMatchObject({
          status: 400,
          said: expect.stringMatching(
            /^Order #\d+ has an edit that isn't finished, so its parcel can't be received\. Confirm it or cancel it first, and press Receive the parcel again\.$/
          ),
        })
        await api.delete(`/admin/order-edits/${id}`, { headers })

        const release = await holdLock(container, `order-refunds:${id}`)
        const press = pressReceive(id).finally(release)
        expect(await press).toMatchObject({
          status: 400,
          said: expect.stringContaining("The store is working on this order's parcel right now."),
        })
        expect(await returnsOf(id)).toEqual([])
        expect((await pressReceive(id)).status).toBe(200)
      })

      it("is received by the next press when a backend died as it opened the return", async () => {
        const { id } = await cameBack("cod")
        // What it leaves: a return that was begun, and is a change of the order that stays open.
        await beginReturnOrderWorkflow(container).run({
          input: { order_id: id, metadata: { parcel_came_back: true } },
        })
        const pressed = await pressReceive(id)
        expect(pressed.status).toBe(200)
        expect(await returnsOf(id)).toEqual([
          expect.objectContaining({ id: pressed.id, status: "requested" }),
        ])
        await received(pressed.id, 1)
        expect(await desk.documentsOf(id)).toContain("credit_note issued 1598 rto")
      })

      it("leaves out the pieces that a return has already", async () => {
        const { id } = await cameBack("cod", 3)
        await operator.returned(id, { goes: [1], locationId: fixture.warehouse_id })
        expect(await toReceive(id)).toEqual({ pieces: 2 })
        const pressed = await pressReceive(id)
        await received(pressed.id, 2)
        expect(await toReceive(id)).toBeUndefined()
      })

      it("that the courier had said was delivered has its cash taken back first, and is then received like any other", async () => {
        const orderId = await desk.placedCod()
        const { awb } = await desk.shipped(orderId)
        for (const status of ["PICKED UP", "DELIVERED", "RTO DELIVERED"]) {
          await desk.scanned(awb, status)
        }
        expect(await toReceive(orderId)).toEqual({ pieces: 1 })
        expect(await pressReceive(orderId)).toMatchObject({
          status: 400,
          said: expect.stringMatching(
            /^Order #\d+ records its cash as paid, and the courier brought its parcel back\. Have the store take that cash back first/
          ),
        })

        await runUndoCapture(container, orderId)
        const pressed = await pressReceive(orderId)
        await received(pressed.id, 1)
        expect(await desk.documentsOf(orderId)).toEqual([
          "invoice issued 1598 cod",
          "credit_note issued 1598 rto",
        ])
        expect((await operator.moneyOf(orderId)).recorded).toEqual([])
      })

      /** The shipment of a second parcel, on its way: Create shipment books one alone, so it is written here. */
      const besideIt = async (orderId: string) => {
        const fulfillments = container.resolve(Modules.FULFILLMENT)
        const awb = `9${orderId.slice(-11)}`
        const tracking_url = `https://shiprocket.co/tracking/${awb}`
        const label_url = "https://shiprocket.co/label/1"
        const { id } = await fulfillments.createFulfillment({
          ...{ location_id: fixture.warehouse_id, provider_id: "shiprocket_shiprocket" },
          ...{ delivery_address: {}, items: [], order: {} },
          labels: [{ tracking_number: awb, tracking_url, label_url }],
          additional_data: {
            shipment: {
              ...{ sr_order_ref: orderId, sr_order_id: "1", sr_shipment_id: "1" },
              ...{ awb, tracking_url, label_url },
            },
          },
        })
        await fulfillments.updateFulfillment(id, { shipped_at: new Date() })
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.ORDER]: { order_id: orderId },
          [Modules.FULFILLMENT]: { fulfillment_id: id },
        })
        const row = await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .createShipments({ order_id: orderId, fulfillment_id: id, sr_order_ref: orderId, awb })
        return row.id
      }

      // ADR 0206: the courier couldn't deliver, and the parcel turned round.
      describe("as its shopper reads it", () => {
        const placedBy = { cod: () => desk.placedCod(), online: () => desk.placedPrepaid() }

        it.each(["cod", "online"] as const)(
          "is coming back from the courier's first return scan on, whatever a later scan says, and is back once the warehouse has it (%s)",
          async (way) => {
            const id = await placedBy[way]()
            const { awb } = await desk.shipped(id)
            await desk.scanned(awb, "PICKED UP")
            expect(await desk.pageOf(id)).toMatchObject({ stage: "shipped", parcel: { awb } })

            for (const label of ["RTO INITIATED", "IN TRANSIT", "RTO OFD"]) {
              await desk.scanned(awb, label)
              // The courier's words and its page go with the stage.
              expect(await desk.pageOf(id)).toMatchObject({ stage: "returning", parcel: null })
            }
            await desk.scanned(awb, "RTO DELIVERED")
            expect(await desk.pageOf(id)).toMatchObject({ stage: "returned", parcel: null })
          }
        )

        /** An order paid online whose parcel has left, its AWB and its shipment. */
        const onItsWay = async () => {
          const id = await desk.placedPrepaid()
          const { awb } = await desk.shipped(id)
          await desk.scanned(awb, "PICKED UP")
          const [row] = await desk.shipmentsOf(id)
          return { id, awb, row: row!.id }
        }
        const stageOf = async (id: string) => (await desk.pageOf(id)).stage
        const change = (id: string, changes: object) =>
          container
            .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
            .updateShipments({ id, ...changes })

        it("says what of the payment is still to go back, the delivery included, until all of it has", async () => {
          const { id, awb } = await onItsWay()
          expect(await desk.pageOf(id)).not.toHaveProperty("refund_owed_paise")
          expect((await operator.refund(id, 98)).status).toBe(200)

          await desk.scanned(awb, "RTO INITIATED")
          expect(await desk.pageOf(id)).toMatchObject({ refund_owed_paise: 150_000 })
          await desk.scanned(awb, "RTO DELIVERED")
          await received((await pressReceive(id)).id, 1)
          expect((await operator.refund(id, 1401)).status).toBe(200)
          expect(await desk.pageOf(id)).toMatchObject({ refund_owed_paise: 9_900 })

          expect((await operator.refund(id, 99)).status).toBe(200)
          const page = await desk.pageOf(id)
          expect(page).not.toHaveProperty("refund_owed_paise")
          expect(page.refunds.map(({ amount_paise }) => amount_paise)).toEqual([
            ...[9_800, 140_100, 9_900],
          ])
          expect(page.stage).toBe("returned")
        })

        it("asks nothing of a cash order, and says nothing of a refund", async () => {
          const { id } = await cameBack("cod")
          const page = await desk.pageOf(id)
          expect(page).toMatchObject({ stage: "returned", refunds: [] })
          expect(page).not.toHaveProperty("refund_owed_paise")
          expect(page.steps.map(({ state }) => state)).not.toContain("current")
        })

        it("is still on its way after a label that Shiprocket's documents don't give a returned parcel", async () => {
          const { id, awb } = await onItsWay()
          for (const label of ["RTO REQUESTED", "RTO LOCK", "RETURNED TO WAREHOUSE", "MISROUTED"]) {
            await desk.scanned(awb, label)
            expect(await desk.pageOf(id)).toMatchObject({
              ...{ stage: "shipped", parcel: { awb, last_status: { label } } },
            })
          }
        })

        it("is delivered when the courier delivered it after all, and comes back though a scan had said delivered", async () => {
          const { id, awb } = await onItsWay()
          await desk.scanned(awb, "RTO INITIATED")
          await desk.scanned(awb, "DELIVERED")
          expect(await desk.pageOf(id)).toMatchObject({ stage: "delivered", parcel: { awb } })

          // Shiprocket's times count whole seconds, and this scan comes after the delivery.
          await new Promise((later) => setTimeout(later, 2_100))
          await desk.scanned(awb, "RTO IN TRANSIT")
          expect(await stageOf(id)).toBe("returning")
          await desk.scanned(awb, "RTO DELIVERED")
          expect(await stageOf(id)).toBe("returned")
        })

        it("reads right though it came back before the store kept when it turned round", async () => {
          const { id, awb, row } = await onItsWay()
          const before = { returning_at: null, last_status_at: new Date(Date.now() - 60_000) }
          await change(row, { ...before, last_status_label: "RTO_OFD" })
          expect(await stageOf(id)).toBe("returning")
          await desk.scanned(awb, "IN TRANSIT")
          expect(await stageOf(id)).toBe("returning")

          await change(row, { ...before, last_status_label: "RTO DELIVERED", stage: "rto" })
          expect(await stageOf(id)).toBe("returned")
        })

        it("leaves the order where its other parcel is: still on its way, or coming back while only one is back", async () => {
          const { id, awb } = await onItsWay()
          const newer = await besideIt(id)
          await change(newer, { returning_at: new Date() })
          expect(await desk.pageOf(id)).toMatchObject({ stage: "shipped", parcel: { awb } })
          await change(newer, { stage: "rto" })
          expect(await desk.pageOf(id)).toMatchObject({ stage: "shipped", parcel: { awb } })

          await desk.scanned(awb, "RTO INITIATED")
          expect(await stageOf(id)).toBe("returning")
          await desk.scanned(awb, "RTO DELIVERED")
          expect(await stageOf(id)).toBe("returned")
        })

        it("leaves the order delivered when its other parcel was", async () => {
          const { id, awb } = await onItsWay()
          const newer = await besideIt(id)
          await desk.scanned(awb, "DELIVERED")
          const delivered = { stage: "delivered", parcel: { awb } }
          expect(await desk.pageOf(id)).toMatchObject(delivered)
          for (const back of [{ returning_at: new Date() }, { stage: "rto" }]) {
            await change(newer, back)
            const page = await desk.pageOf(id)
            expect(page).toMatchObject(delivered)
            expect(page).not.toHaveProperty("refund_owed_paise")
          }
        })
      })

      // ADR 0206: its shopper has paid, and the operator starts the refund.
      describe("whose money hasn't gone back", () => {
        /** What the operator has been told of the order's money, once the job has run this much later. */
        const toldAfter = async (orderId: string, ms: number) => {
          later += ms
          await runFollowUpJob(container)
          const reports = await sentry.reported(orderId, "order_id")
          return reports
            .filter(({ label }) => label === "returned_not_refunded")
            .map(({ value }) => value)
        }
        const still = (amount: string) =>
          `A parcel of this order is back in the warehouse, and ${amount} is still to go back to the shopper`

        it("is told once a day until it has gone, in an issue of its own each time", async () => {
          const { id } = await cameBack("online")
          await received((await pressReceive(id)).id, 1)
          const once = [still("₹1,598")]
          expect(await toldAfter(id, MINUTE)).toEqual(once)
          expect(await toldAfter(id, 5 * MINUTE)).toEqual(once)
          expect(await toldAfter(id, 23 * 60 * MINUTE)).toEqual(once)
          expect(await toldAfter(id, 60 * MINUTE)).toEqual([...once, ...once])
          const issues = await sentry.issuesOf(id, "order_id")
          expect(new Set(issues).size).toBe(2)

          expect((await operator.refund(id, 1598)).status).toBe(200)
          expect(await toldAfter(id, DAY)).toHaveLength(2)
        })

        it("is told for the delivery alone too, long after the job has stopped looking at the order's emails and refunds", async () => {
          const { id } = await cameBack("online")
          expect((await operator.refund(id, 1499)).status).toBe(200)
          expect(await toldAfter(id, 31 * DAY)).toEqual([still("₹99")])
          expect((await operator.refund(id, 99)).status).toBe(200)
          expect(await toldAfter(id, DAY)).toHaveLength(1)
        })

        it("is told for the pieces that came back alone while another parcel of the order isn't back, from when they are received until their own price has gone", async () => {
          const partBack = async () => {
            const { id } = await cameBack("online", 2)
            await besideIt(id)
            return id
          }
          const receiveOne = async (id: string) => received((await pressReceive(id)).id, 1)
          const [id, givenBefore] = [await partBack(), await partBack()]
          expect((await operator.refund(givenBefore, 1499)).status).toBe(200)
          expect(await toldAfter(id, MINUTE)).toEqual([])

          await receiveOne(id)
          await receiveOne(givenBefore)
          expect(await toldAfter(id, DAY)).toEqual([still("₹1,499")])
          // Admin offers the price of this one a second time, and nothing of it is owed.
          expect(await toldAfter(givenBefore, 0)).toEqual([])

          expect((await operator.refund(id, 1499)).status).toBe(200)
          expect(await toldAfter(id, DAY)).toHaveLength(1)
        })

        it("is never told of a cash order, though the store recorded its cash at a Delivered that was wrong", async () => {
          const { id } = await cameBack("cod")
          const recorded = await desk.placedCod()
          const { awb } = await desk.shipped(recorded)
          for (const status of ["PICKED UP", "DELIVERED", "RTO DELIVERED"]) {
            await desk.scanned(awb, status)
          }
          expect((await operator.moneyOf(recorded)).recorded).toEqual(["capture 1598"])
          expect(await toldAfter(id, DAY)).toEqual([])
          expect(await toldAfter(recorded, 0)).toEqual([])
        })
      })
    })
  },
})
