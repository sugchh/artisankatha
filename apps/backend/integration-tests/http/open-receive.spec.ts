import { setTimeout as sleep } from "node:timers/promises"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { openChangeOf } from "../../src/lib/open-changes"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CatalogFixture, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// A receive that is open on an order (ADR 0197), on the booted backend. Medusa writes nothing else on an
// order beside it, and Admin's Receive items opens the next one by itself once some of a return's pieces
// are in. With no piece in it, it holds nothing back; with one, everything waits for the operator.

const razorpay = standInRazorpay()
standInShiprocket()

const MINUTE = 60_000
const OPEN_CHANGE =
  "This order has an edit, a return or a claim that isn't finished. Confirm it or cancel it first. Nothing was sent."

medusaIntegrationTestRunner({
  moduleName: "open-receive",
  testSuite: ({ api, getContainer }) => {
    describe("a receive that is open", () => {
      let container: MedusaContainer
      let fixture: CatalogFixture
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let headers: Record<string, string>
      let errors: jest.SpyInstance
      let restoreClock: () => void
      let later = 0

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + later))
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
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
        errors.mockClear()
      })
      afterEach(() => eventsHaveRun())
      afterAll(() => {
        restoreClock()
        errors.mockRestore()
      })

      /** Two of a piece, paid online and delivered: ₹2,998. */
      async function delivered() {
        const piece = await desk.piece()
        const id = await desk.placedPrepaid({ lines: [{ piece, quantity: 2 }] })
        const { awb } = await desk.shipped(id)
        await desk.scanned(awb, "PICKED UP")
        await desk.scanned(awb, "DELIVERED")
        return { id, piece }
      }

      /** Pieces of an order's one line asked back in Admin, and Admin's page Receive items for them. */
      async function askedBack(orderId: string, quantity: number) {
        const { data } = await api.get(`/admin/orders/${orderId}?fields=items.id`, { headers })
        const line = data.order.items[0].id
        const order = { order_id: orderId, location_id: fixture.warehouse_id }
        const made = await operator.pressed("/admin/returns", order)
        const path = `/admin/returns/${made.return.id}`
        const items = (quantity: number) => ({ items: [{ id: line, quantity }] })
        await operator.pressed(`${path}/request-items`, items(quantity))
        await operator.pressed(`${path}/request`)
        return {
          path,
          /** What the page does as it opens: it begins a receive, and fills in all that was asked back. */
          async opened() {
            await operator.pressed(`${path}/receive`)
            return operator.press(`${path}/receive-items`, items(quantity))
          },
          /** One left open with no piece in it, as when Medusa refuses what the page fills in. */
          empty: () => operator.pressed(`${path}/receive`),
          typed: (quantity: number) => operator.press(`${path}/receive-items`, items(quantity)),
          damaged: (quantity: number) => operator.press(`${path}/dismiss-items`, items(quantity)),
          /** The number of whole ones emptied again. */
          async takenOut() {
            const { data } = await api.get(`/admin/orders/${orderId}/preview`, { headers })
            const [typed] = data.order.items[0].actions as { id: string; action: string }[]
            await api.delete(`${path}/receive-items/${typed!.id}`, { headers })
          },
          /** The page closed without Save. */
          left: () => api.delete(`${path}/receive`, { headers }),
          saved: () => operator.pressed(`${path}/receive/confirm`),
        }
      }

      const stockOf = async ({ inventory_item_id }: CreatedPiece) => {
        const [level] = await container
          .resolve(Modules.INVENTORY)
          .listInventoryLevels({ inventory_item_id })
        return Number(level!.stocked_quantity)
      }
      /** What Razorpay gave back of an order, in rupees. */
      const givenBack = (orderId: string) =>
        razorpay.refundsOf(desk.razorpayOrderOf(orderId)).map(({ amount }) => amount / 100)
      const OK = { status: 200 }

      it("with no piece in it lets the refund of the pieces that came go, once, and the missing piece is received later", async () => {
        const { id, piece } = await delivered()
        const back = await askedBack(id, 2)
        await back.empty()
        expect(await back.typed(1)).toMatchObject(OK)
        await back.saved()
        expect(await back.opened()).toMatchObject({ status: 400 })
        expect(await openChangeOf(container, id)).toBe("a return")

        expect(await operator.refund(id, 1499)).toMatchObject(OK)
        expect(givenBack(id)).toEqual([1499])
        expect(await stockOf(piece)).toBe(9)
        const first = ["invoice issued 2998 razorpay", "credit_note issued 1499 return"]
        expect(await desk.documentsOf(id)).toEqual(first)

        await back.empty()
        expect(await back.typed(1)).toMatchObject(OK)
        await back.saved()
        expect(await stockOf(piece)).toBe(10)
        expect(await operator.refund(id, 1499)).toMatchObject(OK)
        expect(givenBack(id)).toEqual([1499, 1499])
        expect(await desk.documentsOf(id)).toEqual([...first, "credit_note issued 1499 return"])
        expect(await operator.moneyOf(id)).toMatchObject({ outstanding: 0 })
        expect(errors).not.toHaveBeenCalled()
      })

      it("with a piece typed in, whole or damaged, holds the refund back and keeps the piece, until it is saved or taken out", async () => {
        const { id, piece } = await delivered()
        const back = await askedBack(id, 2)
        const refused = { status: 400, data: { message: OPEN_CHANGE } }
        await back.empty()
        expect(await back.damaged(1)).toMatchObject(OK)
        expect(await operator.refund(id, 1499)).toMatchObject(refused)
        await back.left()
        await back.empty()
        expect(await back.typed(1)).toMatchObject(OK)
        expect(await operator.refund(id, 1499)).toMatchObject(refused)
        expect(givenBack(id)).toEqual([])
        await back.saved()
        expect(await stockOf(piece)).toBe(9)

        await back.empty()
        expect(await back.typed(1)).toMatchObject(OK)
        await back.takenOut()
        expect(await operator.refund(id, 1499)).toMatchObject(OK)
        expect(givenBack(id)).toEqual([1499])
      })

      it("never loses a piece that is typed at the moment of a refund: the refund finds it, or the operator reads to type it again", async () => {
        const { id, piece } = await delivered()
        const back = await askedBack(id, 2)
        const orders = container.resolve(Modules.ORDER)
        /** Has a second press come in the middle of the next call of this method. */
        const during = <Method extends "addOrderAction" | "softDeleteOrderChanges">(
          method: Method,
          press: () => ReturnType<typeof operator.press>
        ) => {
          const call = (orders[method] as (...asked: unknown[]) => Promise<never>).bind(orders)
          let second: ReturnType<typeof press> | undefined
          const spy = jest.spyOn(orders, method) as unknown as jest.SpyInstance
          spy.mockImplementationOnce(async (...asked: unknown[]) => {
            second = press()
            await sleep(1_000)
            return call(...asked)
          })
          return () => second!.finally(() => spy.mockRestore())
        }

        await back.empty()
        const refund = during("addOrderAction", () => operator.refund(id, 1499))
        expect(await back.typed(1)).toMatchObject(OK)
        expect(await refund()).toMatchObject({ status: 400, data: { message: OPEN_CHANGE } })
        await back.saved()
        expect(await stockOf(piece)).toBe(9)

        await back.empty()
        const typed = during("softDeleteOrderChanges", () => back.typed(1))
        expect(await operator.refund(id, 1499)).toMatchObject(OK)
        expect(await typed()).toMatchObject({
          status: 400,
          data: {
            message:
              "This receive isn't open any more, so nothing was typed into it. The store closes one with no pieces in it when a refund, a cancellation or a parcel of the order goes on. Reload the page, and type the pieces again.",
          },
        })
        expect(givenBack(id)).toEqual([1499])
        await back.empty()
        expect(await back.typed(1)).toMatchObject(OK)
        await back.saved()
        expect(await stockOf(piece)).toBe(10)
      })

      /** Two of a piece, paid online, booked and not collected yet. One is asked back already. */
      async function bookedAndAskedBack() {
        const piece = await desk.piece()
        const id = await desk.placedPrepaid({ lines: [{ piece, quantity: 2 }] })
        const { awb, fulfilment } = await desk.shipped(id)
        return { id, piece, awb, fulfilment, back: await askedBack(id, 1) }
      }
      /** Admin's buttons on the order's fulfilment. */
      const parcel = ({ id, fulfilment }: { id: string; fulfilment: string }, does: string) =>
        `/admin/orders/${id}/fulfillments/${fulfilment}/${does}`

      it("with no piece in it lets the parcel be cancelled, and then the order", async () => {
        const order = await bookedAndAskedBack()
        await order.back.empty()
        expect(await operator.press(parcel(order, "cancel"))).toMatchObject(OK)
        await order.back.empty()
        expect(await operator.press(`/admin/orders/${order.id}/cancel`)).toMatchObject(OK)
        expect(givenBack(order.id)).toEqual([2998])
        expect((await desk.pageOf(order.id)).stage).toBe("cancelled")
      })

      it("with no piece in it lets Create shipment book the parcel", async () => {
        const order = await bookedAndAskedBack()
        await operator.pressed(parcel(order, "cancel"))
        await order.back.empty()
        const { reference } = await desk.shipped(order.id)
        expect(await desk.parcelsOf(order.id)).toEqual([
          expect.stringMatching(/ CANCELED$/),
          expect.stringMatching(new RegExp(`^${reference} Prepaid \\d+ NEW$`)),
        ])
      })

      it("with no piece in it lets the courier's scan be written, and one that waited for a piece is taken by the job once the piece is out", async () => {
        const { id, awb, back } = await bookedAndAskedBack()
        await back.empty()
        await desk.scanned(awb, "PICKED UP")
        expect((await desk.pageOf(id)).stage).toBe("shipped")
        expect(errors).not.toHaveBeenCalled()

        await back.empty()
        expect(await back.typed(1)).toMatchObject(OK)
        await desk.scanned(awb, "DELIVERED")
        expect((await desk.pageOf(id)).stage).toBe("shipped")
        expect(await runFollowUpJob(container)).toEqual([])
        await back.takenOut()
        expect(await runFollowUpJob(container)).toEqual([
          { key: `scan:${awb}:DELIVERED`, outcome: "done" },
        ])
        expect((await desk.pageOf(id)).stage).toBe("delivered")
      })

      it("with no piece in it lets the operator mark the parcel as shipped", async () => {
        const order = await bookedAndAskedBack()
        await order.back.empty()
        const { data } = await api.get(`/admin/orders/${order.id}?fields=items.id`, { headers })
        const items = [{ id: data.order.items[0].id, quantity: 2 }]
        const marked = { items, labels: [] }
        expect(await operator.press(parcel(order, "shipments"), marked)).toMatchObject(OK)
        expect((await desk.pageOf(order.id)).stage).toBe("shipped")
      })

      it("with no piece in it lets the job write down a refund whose answer was lost", async () => {
        const { id } = await delivered()
        const back = await askedBack(id, 1)
        // More than the piece's price, so it comes off what the order is worth too.
        const { data } = await api.get("/admin/refund-reasons", { headers })
        const paid = await api.get(`/admin/orders/${id}?fields=*payment_collections.payments`, {
          headers,
        })
        const [payment] = paid.data.order.payment_collections[0].payments
        const body = { amount: 2000, refund_reason_id: data.refund_reasons[0].id }
        const refund = () => operator.press(`/admin/payments/${payment.id}/refund`, body)
        expect(await refund()).toMatchObject({ status: 400 })
        razorpay.refundMode(desk.razorpayOrderOf(id), "unlisted")
        expect(await refund()).toMatchObject({ status: 400 })
        razorpay.refundMode(desk.razorpayOrderOf(id), "processed")
        expect(givenBack(id)).toEqual([2000])
        await back.empty()

        later = 11 * MINUTE
        expect(await runFollowUpJob(container)).toContainEqual({
          key: `refunds:${id}`,
          outcome: "done",
        })
        expect(await operator.moneyOf(id)).toMatchObject({
          ...{ outstanding: 0, recorded: ["capture 2998", "refund -2000"] },
        })
        expect(givenBack(id)).toEqual([2000])
        expect(errors).not.toHaveBeenCalled()
      })
    })
  },
})
