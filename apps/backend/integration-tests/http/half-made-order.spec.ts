import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  Modules,
  OrderWorkflowEvents,
  PaymentWebhookEvents,
} from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { readUnreserved } from "../../src/lib/unreserved"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { setupStore } from "../../src/scripts/setup-store"
import { settlePaymentAttemptWorkflow } from "../../src/workflows/checkout/settle-payment-attempt"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun, loseEvents, runLaterNow } from "../helpers/events"
import { halfMade } from "../helpers/half-made"
import { holdLock } from "../helpers/locks"
import { orderPlacer, recordedCaptures, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { SENT, emailsAbout } from "../helpers/ses"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(300_000)

// An order whose making a dead backend cut short, on the booted backend (ADR 0193): settle gives it
// the link and the reservation it lacks, the follow-up job reports what settle couldn't give it, and
// Create shipment refuses it until then. Each order is placed whole through the store's own routes,
// then put back to the rows that the crash left (helpers/half-made.ts). The suite runs the jobs
// itself, on the wall clock plus an offset, and each case has a database of its own. What of an order
// is unreserved is src/lib/__tests__/unreserved.unit.spec.ts's.

const KOLKATA = "700029"
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "half-made-order",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("an order whose making stopped", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let storefront: Record<string, string>
      let admin: { headers: Record<string, string> }
      let placer: OrderPlacer
      let left: ReturnType<typeof halfMade>
      let stole: CreatedPiece
      let saree: CreatedPiece
      let warehouse: string
      let restoreClock: () => void = () => {}
      let offset = 0
      let sentry: ReturnType<typeof recordSentry>

      const advance = (ms: number) => {
        offset += ms
      }
      const owner = () => accountHolder(api, storefront)
      const lines = (pieces: CreatedPiece[]) => pieces.map((piece) => ({ piece }))

      /**
       * An order that a backend was making when it died, before it announced it: nothing sent its
       * emails, and its attempt is still settling.
       */
      async function unfinished(
        provider: "razorpay" | "cod",
        ...pieces: CreatedPiece[]
      ): Promise<string> {
        const announce = loseEvents(container, OrderWorkflowEvents.PLACED)
        const who = await owner()
        const order =
          provider === "cod"
            ? await placer.placedCod(lines(pieces), KOLKATA, who)
            : (await placer.placedPrepaid(lines(pieces), KOLKATA, who)).order_id
        await eventsHaveRun()
        announce()
        await left.unsettled(order)
        return order
      }

      /** The jobs, as their schedules run them: the reconciler's visits, and what the other did. */
      const reconcile = () => reconcilePaymentAttempts(container)
      const followUp = () => runFollowUpJob(container)
      const reported = (order: string) => ({ key: `half-made:${order}`, outcome: "reported" })
      const bothEmails = (order: string) =>
        [`order-confirmed:${order}`, `owner-order:${order}`].map((key) => ({
          key,
          outcome: "done",
        }))

      /** The order as Admin reads it: its status, its cart and its payments. */
      const inAdmin = async (orderId: string) => {
        const fields = [
          "status",
          "cart.id",
          "cart.completed_at",
          "items.id",
          "payment_collections.payments.*",
          "payment_collections.payments.refunds.amount",
        ].join()
        const { data } = await api.get(`/admin/orders/${orderId}?fields=${fields}`, admin)
        return data.order
      }
      const paymentsOf = async (orderId: string) =>
        ((await inAdmin(orderId)).payment_collections ?? []).flatMap(
          ({ payments }: { payments: object[] }) => payments
        )
      const orderCount = async () => (await api.get("/admin/orders?limit=1", admin)).data.count

      /**
       * The operator's repair of an order with no payment, as deploy/README.md says it: the payment's
       * session is marked as waiting, and Admin's Check status then asks its provider again.
       */
      async function checkedStatus(orderId: string): Promise<void> {
        await dbConnection.raw(
          `update payment_session set status = 'pending_authorization'
            where status = 'pending' and payment_collection_id in
              (select payment_collection_id from order_payment_collection
               where order_id = ? and deleted_at is null)`,
          [orderId]
        )
        const fields = "fields=payment_collections.payment_sessions.id"
        const { data } = await api.get(`/admin/orders/${orderId}?${fields}`, admin)
        const session = data.order.payment_collections[0].payment_sessions[0].id
        const pressed = await api.post(
          `/admin/orders/${orderId}/payment-sessions/authorize`,
          { payment_session_id: session },
          admin
        )
        expect(pressed.data.is_authorized).toBe(true)
      }

      /**
       * The operator hides a cancelled copy, as deploy/README.md says it: how many orders that hid, and
       * how many payments' links it took off them.
       */
      async function hidden(orderId: string): Promise<number[]> {
        const { rowCount: orders } = await dbConnection.raw(
          `update "order" set deleted_at = now() where id = ? and status = 'canceled'
            and not exists
              (select 1 from order_payment_collection link
               join payment on payment.payment_collection_id = link.payment_collection_id
               where link.order_id = "order".id
                 and link.deleted_at is null and payment.deleted_at is null)
            and not exists
              (select 1 from payment_attempt
               where payment_attempt.order_id = "order".id and payment_attempt.deleted_at is null)`,
          [orderId]
        )
        const { rowCount: links } = await dbConnection.raw(
          `update order_payment_collection set deleted_at = now() where deleted_at is null
            and order_id = (select id from "order" where id = ? and deleted_at is not null)`,
          [orderId]
        )
        return [orders, links]
      }

      /** Create shipment, as the dialog posts it for an order in cash that was confirmed. */
      const ship = (orderId: string) =>
        shipOrder(api, admin.headers, orderId, { cod_confirmed: true })
      /** What Create shipment has written of an order: its tax documents and its shipments. */
      const papersOf = async (order_id: string) => [
        ...(await container
          .resolve<InvoicingModuleService>(INVOICING_MODULE)
          .listTaxDocuments({ order_id })),
        ...(await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id })),
      ]

      /** The order's own attempt, by the id that the order carries. */
      const attemptOf = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["metadata"],
          filters: { id: orderId },
        })
        return checkout.retrievePaymentAttempt(String(data[0]!.metadata!.attempt_id))
      }
      /** How many of a piece the stock counts as reserved. */
      const reservedOf = async (piece: CreatedPiece) => {
        const [level] = await container
          .resolve(Modules.INVENTORY)
          .listInventoryLevels({ inventory_item_id: piece.inventory_item_id })
        return Number(level!.reserved_quantity)
      }
      /** Sold to somebody else, once the hold of the crashed attempt has run out. */
      const soldMeanwhile = async (piece: CreatedPiece) => {
        advance(11 * MINUTE)
        return placer.placedCod(lines([piece]), KOLKATA, await owner())
      }
      /** The operator finds another one, and counts it. */
      const restocked = (piece: CreatedPiece, stocked_quantity: number) =>
        api.post(
          `/admin/inventory-items/${piece.inventory_item_id}/location-levels/${warehouse}`,
          { stocked_quantity },
          admin
        )
      /** Allocate items, as Admin's form posts it for one line. */
      const allocated = async (orderId: string, piece: CreatedPiece) => {
        const { items } = (
          await api.get(`/admin/orders/${orderId}?fields=items.id,items.variant_id`, admin)
        ).data.order
        const line = items.find((item: any) => item.variant_id === piece.variant_id)
        return api.post(
          "/admin/reservations",
          {
            location_id: warehouse,
            inventory_item_id: piece.inventory_item_id,
            line_item_id: line.id,
            quantity: 1,
          },
          { ...admin, validateStatus: () => true }
        )
      }

      /** What the shop says of a piece to somebody else. */
      const shopSaysOf = async (piece: CreatedPiece) =>
        (
          await api.get(`/store/availability?variant_id=${piece.variant_id}`, {
            headers: storefront,
          })
        ).data.variants[0].state

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        left = halfMade(container, dbConnection)
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        sentry = recordSentry()
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = { headers: await signInOperator(container, api) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        const fixture = await catalogFixture(container)
        warehouse = fixture.warehouse_id
        const piece = (name: string, sku: string) =>
          createPiece(container, fixture, {
            handle: name.toLowerCase(),
            title: `Kantha ${name}`,
            sku,
            price: 1499,
            stocked: 1,
          })
        stole = await piece("Stole", "KANTHA-SAR-001")
        saree = await piece("Saree", "KANTHA-SAR-002")
      })

      beforeEach(() => {
        offset = 0
        razorpay.reset()
      })

      afterAll(async () => {
        restoreClock()
        await sentry.close()
      })

      it("before its reservation has its pieces reserved by settle, once, though three settle it at once, and nobody else buys them", async () => {
        const order = await unfinished("razorpay", stole, saree)
        await left.unreserved(order)
        expect([await reservedOf(stole), await reservedOf(saree)]).toEqual([0, 0])
        const attempt = await attemptOf(order)
        const settle = () =>
          settlePaymentAttemptWorkflow(container).run({
            input: { attempt_id: attempt.id, place_cod_order: false },
          })

        const settled = await Promise.all([settle(), settle(), settle()])

        for (const { result } of settled) {
          expect(result.attempt).toMatchObject({ status: "converted", order_id: order })
        }
        expect([await reservedOf(stole), await reservedOf(saree)]).toEqual([1, 1])
        expect(await shopSaysOf(stole)).toBe("sold_out")
      })

      it("before its reservation waits for the next run while another holds its piece's lock", async () => {
        const order = await unfinished("razorpay", stole)
        await left.unreserved(order)
        const release = await holdLock(container, stole.inventory_item_id)
        try {
          advance(3 * MINUTE)
          expect(await reconcile()).toMatchObject([{ action: "settle" }])
          expect(await attemptOf(order)).toMatchObject({ status: "settling", order_id: null })
          expect(await reservedOf(stole)).toBe(0)
        } finally {
          await release()
        }

        advance(3 * MINUTE)
        await reconcile()
        expect(await attemptOf(order)).toMatchObject({ status: "converted", order_id: order })
        expect(await reservedOf(stole)).toBe(1)
      })

      it("before its reservation, a piece of which was sold meanwhile, keeps the other, is reported once an hour, and is neither shipped nor confirmed until the operator reserves another", async () => {
        const order = await unfinished("razorpay", stole, saree)
        await left.unreserved(order)
        const other = await soldMeanwhile(stole)

        await reconcile()
        expect(await attemptOf(order)).toMatchObject({ status: "converted", order_id: order })
        expect([await reservedOf(stole), await reservedOf(saree)]).toEqual([1, 1])

        expect(await followUp()).toEqual([reported(order)])
        advance(55 * MINUTE)
        expect(await followUp()).toEqual([])
        advance(5 * MINUTE)
        expect(await followUp()).toEqual([reported(order)])
        const report = { label: "half_made_order", value: expect.stringMatching(/isn't reserved/) }
        expect(await sentry.reported(order, "order_id")).toEqual([report, report])
        expect(await emailsAbout(container, order)).toEqual({})

        const refused = await ship(order)
        expect([refused.status, refused.data.message]).toEqual([
          400,
          expect.stringMatching(/^Order #\d+ .*Kantha Stole/),
        ])
        expect(await papersOf(order)).toEqual([])
        // The one who bought it isn't held back.
        expect((await ship(other)).status).toBe(200)

        expect((await allocated(order, stole)).status).toBe(400)
        await restocked(stole, 1)
        expect((await allocated(order, stole)).status).toBe(200)
        expect(await followUp()).toEqual(bothEmails(order))
        expect(await emailsAbout(container, order)).toEqual({
          "order-confirmed": SENT,
          "owner-new-order": SENT,
        })
        expect((await ship(order)).status).toBe(200)
        advance(HOUR)
        expect(await followUp()).toEqual([])
      })

      it("before its reservation, whose piece was sold meanwhile, gives everything back when the operator cancels it, and says that alone", async () => {
        const order = await unfinished("razorpay", stole)
        await left.unreserved(order)
        await soldMeanwhile(stole)
        await reconcile()
        expect(await followUp()).toEqual([reported(order)])

        await api.post(`/admin/orders/${order}/cancel`, {}, admin)
        await eventsHaveRun()

        expect(await paymentsOf(order)).toMatchObject([{ refunds: [{ amount: 1598 }] }])
        // The other shopper's piece stays theirs.
        expect(await reservedOf(stole)).toBe(1)
        advance(HOUR)
        expect(await followUp()).toEqual([])
        expect(await emailsAbout(container, order)).toEqual({ "order-cancelled": SENT })
      })

      it("before its payment and its reservation is told as one with no payment first, then as one whose piece isn't reserved", async () => {
        const order = await unfinished("razorpay", stole)
        await left.unpaid(order)
        await left.unreserved(order)
        await soldMeanwhile(stole)
        await reconcile()
        expect(await followUp()).toEqual([reported(order)])
        expect(await sentry.reported(order, "order_id")).toMatchObject([
          { value: expect.stringMatching(/no payment/) },
        ])

        await checkedStatus(order)
        advance(HOUR)
        expect(await followUp()).toEqual([reported(order)])
        expect(await sentry.reported(order, "order_id")).toMatchObject([
          { value: expect.stringMatching(/no payment/) },
          { value: expect.stringMatching(/isn't reserved/) },
        ])
        expect(await emailsAbout(container, order)).toEqual({})
      })

      it("before its cart knew it, paid online, is the order that settle finds, and no second one is made", async () => {
        const order = await unfinished("razorpay", stole)
        await left.unpaid(order)
        await left.withCartOpen(order)
        await left.withoutCart(order)

        advance(3 * MINUTE)
        await reconcile()

        const attempt = await attemptOf(order)
        expect(attempt).toMatchObject({ status: "converted", order_id: order })
        expect(await inAdmin(order)).toMatchObject({
          cart: { id: attempt.cart_id, completed_at: expect.any(String) },
        })
        expect(await orderCount()).toBe(1)
        expect(await reservedOf(stole)).toBe(1)

        // Its payment is the operator's to look for, as any half-made order's.
        advance(8 * MINUTE)
        expect(await followUp()).toEqual([reported(order)])
        await checkedStatus(order)
        expect(await followUp()).toEqual(bothEmails(order))
      })

      it("before its cart knew it, in cash, stays given up, as its shopper read, and is the operator's to cancel and hide", async () => {
        const copy = await unfinished("cod", stole)
        await left.unpaid(copy)
        await left.withoutCart(copy)

        advance(3 * MINUTE)
        await reconcile()
        expect(await attemptOf(copy)).toMatchObject({ status: "expired", order_id: null })
        advance(8 * MINUTE)
        expect(await followUp()).toEqual([reported(copy)])

        await api.post(`/admin/orders/${copy}/cancel`, {}, admin)
        expect(await hidden(copy)).toEqual([1, 1])
        expect(await reservedOf(stole)).toBe(0)
      })

      it("before it was linked to its payment is linked to it by settle, so that Razorpay's event and the job record it", async () => {
        const order = await unfinished("razorpay", stole)
        const { body, headers } = razorpay.deliver("order.paid")
        await left.unpaid(order)
        await left.withoutPaymentLink(order)

        advance(3 * MINUTE)
        await reconcile()
        expect(await attemptOf(order)).toMatchObject({ status: "converted", order_id: order })
        await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
        await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
        expect(await paymentsOf(order)).toMatchObject([
          { amount: 1598, captured_at: expect.any(String) },
        ])

        advance(11 * MINUTE)
        expect(await followUp()).toEqual([
          ...bothEmails(order),
          { key: `payment:${order}`, outcome: "done" },
        ])
        expect(await recordedCaptures(container, order)).toEqual([1598])
        expect((await ship(order)).status).toBe(200)
      })

      it("for another attempt keeps its bag from being ordered until the operator has cancelled and hidden it, and the bag's payment then makes its order", async () => {
        const copy = await unfinished("razorpay", stole)
        const attempt = await attemptOf(copy)
        await left.unpaid(copy)
        await left.withoutCart(copy)
        await dbConnection.raw(
          `update "order" set metadata = metadata || '{"attempt_id": "pa_another"}' where id = ?`,
          [copy]
        )

        advance(3 * MINUTE)
        await reconcile()
        expect(await checkout.retrievePaymentAttempt(attempt.id)).toMatchObject({
          status: "settling",
          last_error: expect.stringMatching(/Cannot create multiple links/),
        })
        advance(8 * MINUTE)
        expect(await followUp()).toEqual([reported(copy)])

        await api.post(`/admin/orders/${copy}/cancel`, {}, admin)
        expect(await hidden(copy)).toEqual([1, 1])
        advance(3 * MINUTE)
        await reconcile()

        const settled = await checkout.retrievePaymentAttempt(attempt.id)
        expect(settled).toMatchObject({ status: "converted", order_id: expect.any(String) })
        expect(settled.order_id).not.toBe(copy)
        expect(await paymentsOf(settled.order_id!)).toMatchObject([
          { amount: 1598, captured_at: expect.any(String) },
        ])
        expect(await recordedCaptures(container, settled.order_id!)).toEqual([1598])
        expect(await reservedOf(stole)).toBe(1)
      })

      it("is none of the ordinary orders that Admin edits, ships, cancels a parcel of, or takes back", async () => {
        await restocked(stole, 9)
        const order = await placer.placedCod(
          [{ piece: stole, quantity: 2 }],
          KOLKATA,
          await owner()
        )
        const none = async () => expect(await readUnreserved(container, [order])).toEqual(new Map())
        const [{ id: line }] = (await inAdmin(order)).items
        const items = (quantity: number) => ({ items: [{ id: line, quantity }] })
        await none()

        for (const quantity of [3, 2]) {
          await api.post("/admin/order-edits", { order_id: order }, admin)
          await api.post(`/admin/order-edits/${order}/items/item/${line}`, { quantity }, admin)
          await api.post(`/admin/order-edits/${order}/request`, {}, admin)
          await api.post(`/admin/order-edits/${order}/confirm`, {}, admin)
          await none()
        }

        /** Create shipment, and the parcel it booked. */
        const shipped = async () => {
          expect((await ship(order)).status).toBe(200)
          const fields = "fields=fulfillments.id,fulfillments.canceled_at"
          const { data } = await api.get(`/admin/orders/${order}?${fields}`, admin)
          return data.order.fulfillments.find((one: any) => !one.canceled_at).id
        }
        const parcel = await shipped()
        await none()
        await api.post(`/admin/orders/${order}/fulfillments/${parcel}/cancel`, {}, admin)
        await none()
        const whole = await shipped()
        await none()

        const at = `/admin/orders/${order}/fulfillments/${whole}`
        await api.post(`${at}/shipments`, { ...items(2), labels: [] }, admin)
        await api.post(`${at}/mark-as-delivered`, {}, admin)
        await eventsHaveRun()
        const back = await api.post(
          "/admin/returns",
          { order_id: order, location_id: warehouse },
          admin
        )
        const path = `/admin/returns/${back.data.return.id}`
        await api.post(`${path}/request-items`, items(1), admin)
        await api.post(`${path}/request`, {}, admin)
        await api.post(`${path}/receive`, {}, admin)
        await api.post(`${path}/receive-items`, items(1), admin)
        await api.post(`${path}/receive/confirm`, {}, admin)
        await eventsHaveRun()
        await none()
      })
    })
  },
})
