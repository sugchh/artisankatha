import { setTimeout as sleep } from "node:timers/promises"

import { TURNSTILE_TOKEN_HEADER, type PaymentProvider } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  FulfillmentWorkflowEvents,
  MedusaError,
  Modules,
  OrderWorkflowEvents,
  PaymentEvents,
  PaymentWebhookEvents,
} from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { captureDeliveredCash } from "../../src/lib/cod-capture"
import { runFinishCapture } from "../../src/lib/finish-capture"
import { FOLLOW_UP_LOCK_KEY, runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { notifyOrderShipped } from "../../src/lib/order-notifications"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { correctEveryTaxDocument } from "../../src/lib/tax-corrections"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import { CHECKOUT_EVENTS } from "../../src/modules/checkout/attempt"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { setupStore } from "../../src/scripts/setup-store"
import { issueInvoiceWorkflow } from "../../src/workflows/invoicing/issue-invoice"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun, forgetLater, loseEvents, runLaterNow } from "../helpers/events"
import { holdLock } from "../helpers/locks"
import { orderPlacer, recordedCaptures, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { snapshot } from "../helpers/snapshot"
import { SENT, emailsAbout } from "../helpers/ses"
import { courierScan, readCourierOrder, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, shopper } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// The follow-up job on the booted backend (ADR 0164, ADR 0168): orders placed, shipped, delivered,
// cancelled, refunded and returned through the store's own routes and Admin's, whose events are lost
// or whose follow-ups failed, and orders left half made as a backend that dies leaves them. The suite
// runs the job itself, since the tests never run it on its schedule (setup.js). The rows carry the
// wall clock's times, so the store's clock runs on the wall clock plus an offset that a case moves
// forward. Each case has a database of its own, and what a run answers is all that it did. What is
// owed when is src/lib/__tests__/follow-ups.unit.spec.ts's.

const KOLKATA = "700029"
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "follow-ups",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("the follow-up job", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let storefront: Record<string, string>
      let admin: { headers: Record<string, string> }
      let placer: OrderPlacer
      let piece: CreatedPiece
      let warehouse: string
      let restoreClock: () => void = () => {}
      let offset = 0
      let sentry: ReturnType<typeof recordSentry>
      let errors: jest.SpyInstance
      let warnings: jest.SpyInstance

      const advance = (ms: number) => {
        offset += ms
      }
      const run = () => runFollowUpJob(container)
      const tried = (outcome: string, ...keys: string[]) => keys.map((key) => ({ key, outcome }))
      const done = (...keys: string[]) => tried("done", ...keys)
      const placedKeys = (order: string) => [`order-confirmed:${order}`, `owner-order:${order}`]

      const BOTH_SENT = { "order-confirmed": SENT, "owner-new-order": SENT }

      const owner = (email?: string) => accountHolder(api, storefront, email)
      /** A cash order of an account of its own. */
      const ordered = async (email?: string) =>
        placer.placedCod([{ piece }], KOLKATA, await owner(email))
      /** The order's view, as the page of the shopper whose token `who` carries reads it. */
      const pageOf = async (orderId: string, who: Record<string, string>) => {
        const headers = { ...storefront, ...who }
        return (await api.get(`/store/customers/me/orders/${orderId}`, { headers })).data
      }
      const attemptOf = async (orderId: string) =>
        (await checkout.listPaymentAttempts({ order_id: orderId }))[0]!

      /** Everything the job could change of an order: its payment, its attempt, its emails, its documents. */
      const everything = () =>
        snapshot(container, [
          ["order", ["*", "metadata", "transactions.*", "payment_collections.id"]],
          ["payment_collection", ["*", "payments.*", "payment_sessions.*"]],
          ["payment_attempt", ["*"]],
          ["notification", ["*"]],
          ["tax_document", ["*"]],
        ])

      /** What Admin's page for an order says of its money, in rupees. */
      const moneyOf = async (id: string) => {
        const { data } = await api.get(`/admin/orders/${id}?fields=payment_status,summary.*`, admin)
        const { payment_status, summary } = data.order
        return { payment_status, outstanding: summary.pending_difference }
      }

      const paymentCollectionOf =
        "(select payment_collection_id from order_payment_collection where order_id = ?)"

      /** What a backend leaves that dies once an order is linked and before its payment is recorded. */
      async function diedBeforePayment(orderId: string): Promise<void> {
        // An order paid online has its capture too, and its transaction, which its sums follow.
        const orders = container.resolve(Modules.ORDER)
        const recorded = await orders.listOrderTransactions({ order_id: orderId })
        if (recorded.length > 0) await orders.deleteOrderTransactions(recorded.map(({ id }) => id))
        await dbConnection.raw(
          `delete from capture where payment_id in
            (select id from payment where payment_collection_id in ${paymentCollectionOf})`,
          [orderId]
        )
        await dbConnection.raw(
          `delete from payment where payment_collection_id in ${paymentCollectionOf}`,
          [orderId]
        )
        await dbConnection.raw(
          `update payment_session set status = 'pending', authorized_at = null
            where payment_collection_id in ${paymentCollectionOf}`,
          [orderId]
        )
        await dbConnection.raw(
          `update payment_collection set status = 'not_paid', authorized_amount = null,
              captured_amount = null, completed_at = null
            where id in ${paymentCollectionOf}`,
          [orderId]
        )
      }

      /**
       * An order paid online that a backend was making when it died, once Razorpay's `order.paid`,
       * which waited in Redis, has run on it: Medusa added the captured payment, and nothing on the
       * order says so. Its emails have gone.
       */
      async function paidByEvent(): Promise<string> {
        const { order_id } = await placer.placedPrepaid([{ piece }], KOLKATA, await owner())
        await eventsHaveRun()
        const { body, headers } = razorpay.deliver("order.paid")
        await diedBeforePayment(order_id)
        await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
        // The store's own answer to the delivery is lost with the backend: 2 seconds later it would
        // record the payment, in this case or, on a busy machine, in the next (ADR 0190).
        await forgetLater(container, CHECKOUT_EVENTS.razorpay_paid)
        await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
        expect(await moneyOf(order_id)).toEqual({ payment_status: "captured", outstanding: 1598 })
        expect(await recordedCaptures(container, order_id)).toEqual([])
        return order_id
      }

      /** An order that the shopper paid for again, once its first making had failed after the capture. */
      const paidAgain = async (provider: PaymentProvider, refund: "processed" | "refused") =>
        placer.paidAgain(container, [{ piece }], KOLKATA, await owner(), provider, refund)

      /**
       * The operator's repair, as deploy/README.md says it: the payment's session is marked as
       * waiting, and Admin's Check status then has the payment's provider asked again.
       */
      async function repaired(orderId: string): Promise<void> {
        await dbConnection.raw(
          `update payment_session set status = 'pending_authorization'
            where status = 'pending' and payment_collection_id in ${paymentCollectionOf}`,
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
       * What a backend leaves that dies once it has saved an order and before the order's cart knows
       * it: the next settle makes the order again, and this copy stays.
       */
      async function leftoverCopy(orderId: string): Promise<string> {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["email", "currency_code", "region_id", "customer_id", "metadata", "items.title"],
          filters: { id: orderId },
        })
        const { email, currency_code, region_id, customer_id, metadata, items } = data[0]!
        const copy = await container.resolve(Modules.ORDER).createOrders({
          ...{ email: String(email), currency_code, region_id: String(region_id) },
          ...{ customer_id: String(customer_id), metadata: metadata ?? {} },
          items: [{ title: String(items![0]!.title), quantity: 1, unit_price: 1499 }],
          shipping_address: { first_name: "Asha", address_1: "12 Lake Road", city: "Kolkata" },
        })
        return copy.id
      }
      const reported = (...orders: string[]) =>
        orders.map((order) => ({ key: `half-made:${order}`, outcome: "reported" }))

      /** Does this while the events of these names are lost, and waits until the others have run. */
      async function losing<Answer>(names: string[], act: () => Promise<Answer>): Promise<Answer> {
        const restore = loseEvents(container, ...names)
        try {
          return await act()
        } finally {
          restore()
          await eventsHaveRun()
        }
      }

      /** A cash order whose confirmation and alert never went, since nothing announced it. */
      const unannounced = (email?: string) =>
        losing([OrderWorkflowEvents.PLACED], () => ordered(email))

      /** The parcel Create shipment books for an order: its fulfilment's id and its AWB. */
      async function booked(orderId: string) {
        const answer = await shipOrder(api, admin.headers, orderId, { cod_confirmed: true })
        expect(answer.status).toBe(200)
        const [row] = await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id: orderId })
        return { fulfilment: row!.fulfillment_id!, awb: row!.awb! }
      }

      /** The courier scans a parcel, and Shiprocket tells the store. */
      async function scanned(awb: string, status: string) {
        const key = String(process.env.SHIPROCKET_WEBHOOK_TOKEN)
        const body = await courierScan(awb, status)
        await api.post("/webhooks/courier-events", body, { headers: { "x-api-key": key } })
      }

      /** Admin's Mark as delivered on a parcel. */
      const markDelivered = (orderId: string, fulfilment: string) =>
        api.post(`/admin/orders/${orderId}/fulfillments/${fulfilment}/mark-as-delivered`, {}, admin)

      /** Makes every order one placed and shipped 9 days ago, so the job finds it by what came later. */
      async function placedLongAgo(): Promise<void> {
        const earlier = (column: string) => `set ${column} = ${column} - interval '9 days'`
        await dbConnection.raw(`update "order" ${earlier("created_at")}`)
        await dbConnection.raw(`update fulfillment ${earlier("shipped_at")}`)
      }

      /** A cash order whose delivery nothing announced, so its cash was never recorded. */
      async function deliveredUnannounced() {
        const order = await ordered()
        const { fulfilment, awb } = await booked(order)
        await scanned(awb, "PICKED UP")
        await losing([FulfillmentWorkflowEvents.DELIVERY_CREATED], () =>
          markDelivered(order, fulfilment)
        )
        expect(await recordedCaptures(container, order)).toEqual([])
        return { order, fulfilment }
      }
      /** An order's tax documents: each one's kind, its status, what it answers and its total. */
      const documentsOf = async (order_id: string) =>
        (
          await container
            .resolve<InvoicingModuleService>(INVOICING_MODULE)
            .listTaxDocuments({ order_id }, { order: { issued_at: "ASC" } })
        ).map(({ kind, status, refund_ref, totals }) => ({
          ...{ kind, status, refund_ref },
          total: totals?.total_paise,
        }))
      const invoiced = (order_id: string) =>
        issueInvoiceWorkflow(container).run({ input: { order_id } })

      /** Pieces of a cash order asked back in Admin, and as many of them received as the box held. */
      async function returned(orderId: string, asked: number, received = asked) {
        const { data } = await api.get(`/admin/orders/${orderId}?fields=items.id`, admin)
        const items = (quantity: number) => ({
          items: [{ id: data.order.items[0].id, quantity }],
        })
        const created = await api.post(
          "/admin/returns",
          { order_id: orderId, location_id: warehouse },
          admin
        )
        const path = `/admin/returns/${created.data.return.id}`
        await api.post(`${path}/request-items`, items(asked), admin)
        await api.post(`${path}/request`, {}, admin)
        await api.post(`${path}/receive`, {}, admin)
        await api.post(`${path}/receive-items`, items(received), admin)
        const { data: confirmed } = await api.post(`${path}/receive/confirm`, {}, admin)
        return confirmed.return as { id: string; status: string; received_at: string | null }
      }

      /** Two pieces of a cash order requested back in Admin, and one of them received: the return. */
      async function returnedInPart(orderId: string): Promise<string> {
        const { id, ...back } = await returned(orderId, 2, 1)
        expect(back).toMatchObject({ status: "partially_received", received_at: null })
        return id
      }

      const paymentOf = (...orders: string[]) => orders.map((order) => `payment:${order}`)
      const taxOf = (...orders: string[]) => orders.map((order) => `tax:${order}`)
      const cashOf = (...orders: string[]) => orders.map((order) => `cash:${order}`)

      /** Admin's Refund on an online order's payment: the refund's id. */
      async function refunded(orderId: string, amount: number): Promise<string> {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.id"],
          filters: { id: orderId },
        })
        const payment = data[0]!.payment_collections![0]!.payments![0]!.id
        const answer = await api.post(`/admin/payments/${payment}/refund`, { amount }, admin)
        return answer.data.payment.refunds.at(-1).id
      }

      /**
       * A payment that comes this long after Pay was pressed, for a bag that changed in another tab
       * meanwhile, so it is refunded: its attempt.
       */
      async function unhonoured(later = 0): Promise<string> {
        const [who, lines] = [await owner(), [{ piece }]]
        const { cartId, as, started, pay } = await placer.pressedPay(lines, KOLKATA, who)
        const line = { variant_id: piece.variant_id, quantity: 1 }
        await api.post(`/store/carts/${cartId}/line-items`, line, as)
        advance(later)
        expect((await pay()).confirmed).toMatchObject({ status: "refund_pending", order: null })
        return started.attempt_id
      }

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
        errors = jest.spyOn(logger, "error")
        warnings = jest.spyOn(logger, "warn")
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
        piece = await createPiece(container, fixture, {
          handle: "follow-ups",
          title: "Kantha Stole",
          sku: "KANTHA-STO-001",
          price: 1499,
          stocked: 9,
        })
      })

      beforeEach(() => {
        offset = 0
        razorpay.reset()
        errors.mockClear()
        warnings.mockClear()
      })

      afterAll(async () => {
        restoreClock()
        errors.mockRestore()
        warnings.mockRestore()
        await sentry.close()
      })

      it("sends an order whose announcement was lost its confirmation and its alert, once each", async () => {
        const order = await unannounced()
        expect(await emailsAbout(container, order)).toEqual({})
        advance(9 * MINUTE)
        expect(await run()).toEqual([])

        advance(2 * MINUTE)
        expect(await run()).toEqual(done(...placedKeys(order)))
        expect(await emailsAbout(container, order)).toEqual(BOTH_SENT)

        advance(5 * MINUTE)
        expect(await run()).toEqual([])
        expect(await emailsAbout(container, order)).toEqual(BOTH_SENT)
      })

      // The owner's words (ADR 0193): the page says that the details were emailed, or that they come soon.
      it("has the page of an order say that its confirmation is still to come for as long as it is, and never of an ordinary order", async () => {
        const who = await owner()
        const placing = () => placer.placedCod([{ piece }], KOLKATA, who)
        const ordinary = await placing()
        const [waits, quiet] = await losing([OrderWorkflowEvents.PLACED], async () => [
          await placing(),
          await placing(),
        ])
        await container.resolve(Modules.ORDER).updateOrders(quiet!, { no_notification: true })
        const said = async () => {
          const pages = [ordinary, waits!, quiet!].map((order) => pageOf(order, who))
          return (await Promise.all(pages)).map(({ confirmation }) => confirmation)
        }

        advance(MINUTE)
        expect(await said()).toEqual([undefined, undefined, undefined])
        advance(2 * MINUTE)
        expect(await said()).toEqual([undefined, "soon", "none"])

        advance(3 * DAY)
        expect(await said()).toEqual([undefined, "none", "none"])
        advance(-3 * DAY + 8 * MINUTE)
        expect(await run()).toEqual(done(...placedKeys(waits!)))
        expect(await said()).toEqual([undefined, undefined, "none"])
      })

      it("leaves the run to the one holding its lock", async () => {
        const release = await holdLock(container, FOLLOW_UP_LOCK_KEY)
        expect(await run()).toBeNull()
        await release()
        expect(await run()).toEqual([])
      })

      it("sends the shipped email of a parcel the courier's scan moved, and none for one the operator marked by hand", async () => {
        const [byScan, byHand] = [await ordered(), await ordered()]
        const [scannedParcel, handedOver] = [await booked(byScan), await booked(byHand)]
        await losing([FulfillmentWorkflowEvents.SHIPMENT_CREATED], async () => {
          await scanned(scannedParcel.awb, "PICKED UP")
          const { data } = await api.get(`/admin/orders/${byHand}?fields=items.id`, admin)
          const { awb, fulfilment } = handedOver
          await api.post(
            `/admin/orders/${byHand}/fulfillments/${fulfilment}/shipments`,
            {
              items: [{ id: data.order.items[0].id, quantity: 1 }],
              labels: [
                {
                  tracking_number: awb,
                  tracking_url: `https://shiprocket.co/tracking/${awb}`,
                  label_url: "#",
                },
              ],
              no_notification: true,
            },
            admin
          )
        })
        // A scan of the parcel marked by hand comes later, and is kept on it all the same.
        await scanned(handedOver.awb, "PICKED UP")

        advance(11 * MINUTE)
        expect(await run()).toEqual(done(`shipped:${scannedParcel.fulfilment}`))
        expect(
          await emailsAbout(container, scannedParcel.fulfilment, handedOver.fulfilment)
        ).toEqual({
          "order-shipped": SENT,
        })
      })

      it("sends no shipped email for a parcel that is coming back, nor does a later try of its event", async () => {
        const { fulfilment, awb } = await booked(await ordered())
        await losing([FulfillmentWorkflowEvents.SHIPMENT_CREATED], () => scanned(awb, "PICKED UP"))
        await scanned(awb, "RTO INITIATED")
        warnings.mockClear()

        advance(11 * MINUTE)
        expect(await run()).toEqual([])
        await notifyOrderShipped(container, fulfilment)
        expect(await emailsAbout(container, fulfilment)).toEqual({})
        expect(warnings).not.toHaveBeenCalled()
      })

      it("sends an order cancelled before its confirmation went the cancelled email alone", async () => {
        const events = [OrderWorkflowEvents.PLACED, OrderWorkflowEvents.CANCELED]
        const order = await losing(events, async () => {
          const placed = await ordered()
          await api.post(`/admin/orders/${placed}/cancel`, {}, admin)
          return placed
        })

        advance(11 * MINUTE)
        expect(await run()).toEqual(done(`cancelled:${order}`))
        expect(await emailsAbout(container, order)).toEqual({ "order-cancelled": SENT })
      })

      it("sends the email of the one refund whose email never went", async () => {
        const { order_id } = await placer.placedPrepaid([{ piece }], KOLKATA, await owner())
        const told = await refunded(order_id, 100)
        await eventsHaveRun()
        const untold = await losing([PaymentEvents.REFUNDED], () => refunded(order_id, 200))
        expect(await emailsAbout(container, untold)).toEqual({})

        advance(11 * MINUTE)
        expect(await run()).toEqual(done(`refund:${untold}`))
        expect(await emailsAbout(container, untold)).toEqual({ "refund-initiated": SENT })
        expect(await emailsAbout(container, told)).toEqual({ "refund-initiated": SENT })
      })

      it("sends the email about a payment that couldn't become an order, 3 days back from its refund, and none for a refund from before the store kept its time", async () => {
        const [attempt, older] = await losing([CHECKOUT_EVENTS.refunded_unavailable], async () => [
          // Paid 2 days after Pay was pressed, as a payment still may be.
          await unhonoured(2 * DAY),
          await unhonoured(),
        ])
        await checkout.updatePaymentAttempts({ id: older, refund_taken_at: null })

        advance(2 * DAY)
        expect(await run()).toEqual(done(`payment-refunded-unavailable:${attempt}`))
        expect(await emailsAbout(container, attempt, older)).toEqual({
          "payment-refunded-unavailable": SENT,
        })
      })

      it("reports an email that fails with its order, sends the others, and tries it again 3 hours after the order, then once an hour", async () => {
        const { email } = shopper()
        const refused = await unannounced(email)
        const fine = await unannounced()
        // SES refuses the account's address until the shopper corrects it.
        const customers = container.resolve(Modules.CUSTOMER)
        const [account] = await customers.listCustomers({ email, has_account: true })
        await customers.updateCustomers(account!.id, { email: `unverified-${email}` })
        const [confirmation, alert] = placedKeys(refused)
        const failure = {
          label: "email_not_sent",
          value: expect.stringContaining("code=MessageRejected template=order-confirmed"),
        }

        advance(11 * MINUTE)
        expect(await run()).toEqual([
          ...tried("failed", confirmation!),
          ...done(alert!, ...placedKeys(fine)),
        ])
        expect(await sentry.reported(refused, "order")).toEqual([failure])
        expect(await sentry.reported(fine, "order")).toEqual([])
        advance(2 * HOUR)
        expect(await run()).toEqual([])

        advance(50 * MINUTE)
        expect(await run()).toEqual(tried("failed", confirmation!))
        expect(await sentry.reported(refused, "order")).toEqual([failure, failure])
        await customers.updateCustomers(account!.id, { email })
        advance(55 * MINUTE)
        expect(await run()).toEqual([])
        advance(5 * MINUTE)
        expect(await run()).toEqual(done(confirmation!))
        expect(await emailsAbout(container, refused)).toEqual(BOTH_SENT)
      })

      it("tries an order that can't be read once an hour, though no email of it has a row, and names it each time", async () => {
        const order = await unannounced()
        await dbConnection.raw(`update "order" set shipping_address_id = null where id = ?`, [
          order,
        ])
        const lines = () =>
          errors.mock.calls.map(([line]) => String(line)).filter((line) => line.includes(order))
        const why = `order=${order} cause=Order ${order} has no email or no delivery address`

        advance(40 * MINUTE)
        expect(await run()).toEqual(tried("failed", ...placedKeys(order)))
        expect(await emailsAbout(container, order)).toEqual({})
        expect(lines().sort()).toEqual([
          `email_not_sent template=order-confirmed ${why}`,
          `email_not_sent template=owner-new-order ${why}`,
        ])
        expect(await sentry.reported(order, "order")).toHaveLength(2)

        advance(5 * MINUTE)
        expect(await run()).toEqual([])
        advance(55 * MINUTE)
        expect(await run()).toEqual(tried("failed", ...placedKeys(order)))
        expect(await sentry.reported(order, "order")).toHaveLength(4)
      })

      it("leaves an email another run is sending to that run, and looks again at the next one", async () => {
        const order = await unannounced()
        const [confirmation, alert] = placedKeys(order)
        const release = await holdLock(container, `email:${confirmation}`)

        advance(11 * MINUTE)
        expect(await run()).toEqual([...tried("under_way", confirmation!), ...done(alert!)])
        expect(await sentry.reported(order, "order")).toEqual([])
        await release()

        advance(5 * MINUTE)
        expect(await run()).toEqual(done(confirmation!))
        expect(await emailsAbout(container, order)).toEqual(BOTH_SENT)
      })

      it("follows no order whose notifications are off, or that its payment attempt doesn't name", async () => {
        const [quiet, copy] = [await unannounced(), await unannounced()]
        await container.resolve(Modules.ORDER).updateOrders(quiet, { no_notification: true })
        const { id } = await attemptOf(copy)
        await checkout.updatePaymentAttempts({ id, order_id: "order_made_after_it" })

        advance(11 * MINUTE)
        // The second reads as a leftover copy, so the operator hears of it, and nobody else does.
        expect(await run()).toEqual(reported(copy))
        expect(await emailsAbout(container, quiet, copy)).toEqual({})
        expect([errors.mock.calls, warnings.mock.calls]).toEqual([
          [[expect.stringContaining(`half_made_order order_id=${copy} `)]],
          [],
        ])
      })

      it("reports an order with no payment recorded once an hour by its id, changes nothing on it, and sends its emails once it is repaired", async () => {
        const order = await unannounced()
        await diedBeforePayment(order)
        const before = await everything()
        const failure = {
          label: "half_made_order",
          value: expect.stringMatching(/no payment/),
        }

        advance(9 * MINUTE)
        expect(await run()).toEqual([])
        advance(2 * MINUTE)
        expect(await run()).toEqual(reported(order))
        expect(await sentry.reported(order, "order_id")).toEqual([failure])
        advance(55 * MINUTE)
        expect(await run()).toEqual([])
        advance(5 * MINUTE)
        expect(await run()).toEqual(reported(order))
        expect(await sentry.reported(order, "order_id")).toEqual([failure, failure])
        expect(await everything()).toEqual(before)

        await repaired(order)
        advance(5 * MINUTE)
        expect(await run()).toEqual(done(...placedKeys(order)))
        expect(await emailsAbout(container, order)).toEqual(BOTH_SENT)
        advance(HOUR)
        expect(await run()).toEqual([])
      })

      it("reports a leftover copy until the operator cancels it, holds back none of the real order's emails, and never reports an order made in Admin", async () => {
        const real = await unannounced()
        const copy = await leftoverCopy(real)
        const byHand = await leftoverCopy(real)
        await container.resolve(Modules.ORDER).updateOrders(byHand, { metadata: null })
        const [confirmation, alert] = placedKeys(real)
        const release = await holdLock(container, `email:${confirmation}`)

        advance(11 * MINUTE)
        expect(await run()).toEqual([
          ...reported(copy),
          ...tried("under_way", confirmation!),
          ...done(alert!),
        ])
        expect(await sentry.reported(copy, "order_id")).toEqual([
          { label: "half_made_order", value: expect.stringMatching(/leftover copy/) },
        ])
        const line = errors.mock.calls.map(([said]) => String(said)).find((it) => it.includes(copy))
        expect(line).toContain(`kind=leftover_copy attempt_order=${real}`)
        await release()

        // The copy's report was 5 minutes ago, and the two share their payment attempt.
        advance(5 * MINUTE)
        expect(await run()).toEqual(done(confirmation!))
        expect(await emailsAbout(container, real, copy, byHand)).toEqual(BOTH_SENT)

        await losing([OrderWorkflowEvents.CANCELED], () =>
          api.post(`/admin/orders/${copy}/cancel`, {}, admin)
        )
        advance(HOUR)
        expect(await run()).toEqual([])
        expect(await sentry.reported(copy, "order_id")).toHaveLength(1)
        for (const order of [real, byHand]) {
          expect(await sentry.reported(order, "order_id")).toEqual([])
        }
      })

      it("records the cash of a delivered order 3 hours on, when nothing announced its delivery or its first try stopped half way, and once", async () => {
        const [unannounced, halfRecorded] = [
          await deliveredUnannounced(),
          await deliveredUnannounced(),
        ]
        const gone = new Error("Connection terminated unexpectedly")
        const write = jest
          .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
          .mockRejectedValueOnce(gone)
        // A workflow rejects with a plain copy of its error.
        await expect(
          captureDeliveredCash(container, halfRecorded.fulfilment)
        ).rejects.toMatchObject({
          message: gone.message,
        })
        write.mockRestore()
        expect(await recordedCaptures(container, halfRecorded.order)).toEqual([])
        await placedLongAgo()

        advance(3 * HOUR - MINUTE)
        expect(await run()).toEqual([])
        advance(2 * MINUTE)
        expect(await run()).toEqual(done(...cashOf(unannounced.order, halfRecorded.order)))
        for (const { order } of [unannounced, halfRecorded]) {
          expect(await recordedCaptures(container, order)).toEqual([1598])
        }

        advance(HOUR)
        expect(await run()).toEqual([])
      })

      it("issues the credit note of a refund and of a return received in part, and cancels a cancelled order's invoice, 3 hours on and once each, when no event did", async () => {
        const { order_id: online } = await placer.placedPrepaid([{ piece }], KOLKATA, await owner())
        const cancelled = await ordered()
        const inPart = await placer.placedCod([{ piece, quantity: 2 }], KOLKATA, await owner())
        await Promise.all([invoiced(online), invoiced(cancelled)])
        const { awb } = await booked(inPart)
        await scanned(awb, "PICKED UP")
        const events = [
          PaymentEvents.REFUNDED,
          OrderWorkflowEvents.CANCELED,
          OrderWorkflowEvents.RETURN_RECEIVED,
        ]
        const [refund, back] = await losing(events, async () => {
          const made = await refunded(online, 100)
          await api.post(`/admin/orders/${cancelled}/cancel`, {}, admin)
          return [made, await returnedInPart(inPart)] as const
        })
        const issued = { kind: "invoice", status: "issued", refund_ref: null }
        const before = await Promise.all([online, cancelled, inPart].map(documentsOf))
        expect(before).toEqual([
          [{ ...issued, total: 159_800 }],
          [{ ...issued, total: 159_800 }],
          // Two pieces at ₹1,499, whose delivery is free.
          [{ ...issued, total: 299_800 }],
        ])

        await placedLongAgo()

        // The emails of the same lost events come first.
        advance(3 * HOUR - MINUTE)
        expect(await run()).toEqual(done(`refund:${refund}`, `cancelled:${cancelled}`))
        advance(2 * MINUTE)
        expect(await run()).toEqual(done(...taxOf(online, cancelled, inPart)))
        const note = { kind: "credit_note", status: "issued" }
        expect(await documentsOf(online)).toEqual([
          ...before[0]!,
          { ...note, refund_ref: refund, total: 10_000 },
        ])
        expect(await documentsOf(cancelled)).toEqual([{ ...before[1]![0]!, status: "cancelled" }])
        expect(await documentsOf(inPart)).toEqual([
          ...before[2]!,
          { ...note, refund_ref: back, total: 149_900 },
        ])

        advance(HOUR)
        expect(await run()).toEqual([])
      })

      it("writes, sends and reports nothing for orders whose cash and documents are in order, though one was refunded in full and then cancelled", async () => {
        const prepaid = async () => {
          const { order_id } = await placer.placedPrepaid([{ piece }], KOLKATA, await owner())
          await invoiced(order_id)
          return order_id
        }
        const [inPart, inFull] = [await prepaid(), await prepaid()]
        await refunded(inPart, 100)
        await refunded(inFull, 1598)
        await eventsHaveRun()
        await api.post(`/admin/orders/${inFull}/cancel`, {}, admin)
        const cash = await ordered()
        const parcel = await booked(cash)
        await scanned(parcel.awb, "PICKED UP")
        await markDelivered(cash, parcel.fulfilment)
        const back = await placer.placedCod([{ piece, quantity: 2 }], KOLKATA, await owner())
        await scanned((await booked(back)).awb, "PICKED UP")
        await returnedInPart(back)
        await eventsHaveRun()
        // The first look keeps that Razorpay has processed the refunds, and none looks again (ADR 0191).
        advance(11 * MINUTE)
        expect(await run()).toEqual([])
        const documents = await Promise.all([inPart, inFull, cash, back].map(documentsOf))
        // The full refund's note left the invoice nothing for the cancellation to take back.
        expect(documents.map((all) => all.length)).toEqual([2, 2, 1, 2])
        expect(await recordedCaptures(container, cash)).toEqual([1598])
        const before = await everything()
        errors.mockClear()
        warnings.mockClear()
        const said = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "info")

        for (const later of [3 * HOUR + MINUTE, HOUR, 2 * DAY]) {
          advance(later)
          expect(await run()).toEqual([])
        }
        expect(await everything()).toEqual(before)
        expect([errors.mock.calls, warnings.mock.calls, said.mock.calls]).toEqual([[], [], []])
        said.mockRestore()
      })

      it("reports a credit note and a cash payment that fail with their orders, does the rest, and tries both again an hour later", async () => {
        const refundedUnannounced = async () => {
          const { order_id } = await placer.placedPrepaid([{ piece }], KOLKATA, await owner())
          await invoiced(order_id)
          await losing([PaymentEvents.REFUNDED], () => refunded(order_id, 100))
          return order_id
        }
        const refusedNote = await refundedUnannounced()
        const { order: refusedCash } = await deliveredUnannounced()
        const fine = await refundedUnannounced()
        advance(11 * MINUTE)
        // The refunds' emails, which the same events lost.
        expect((await run())!.map(({ outcome }) => outcome)).toEqual(["done", "done"])
        const gone = new Error("Connection terminated unexpectedly")
        const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
        const refusals = [
          jest.spyOn(invoicing, "createTaxDocuments").mockRejectedValueOnce(gone),
          jest
            .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
            .mockRejectedValueOnce(gone),
        ]

        advance(3 * HOUR)
        expect(await run()).toEqual([
          ...tried("failed", ...taxOf(refusedNote), ...cashOf(refusedCash)),
          ...done(...taxOf(fine)),
        ])
        for (const refusal of refusals) refusal.mockRestore()
        const report = (label: string) => [{ label, value: gone.message }]
        expect(await sentry.reported(refusedNote, "order_id")).toEqual(
          report("tax_correction_failed")
        )
        expect(await sentry.reported(refusedCash, "order_id")).toEqual(report("cod_capture_failed"))
        expect(await sentry.reported(fine, "order_id")).toEqual([])

        advance(55 * MINUTE)
        expect(await run()).toEqual([])
        advance(5 * MINUTE)
        expect(await run()).toEqual(done(...taxOf(refusedNote), ...cashOf(refusedCash)))
        expect(await documentsOf(refusedNote)).toHaveLength(2)
        expect(await recordedCaptures(container, refusedCash)).toEqual([1598])
      })

      it("goes on reporting a delivered order's cash once Medusa cancelled its payment for a piece that came back, until the operator marks the rest as paid, and never a parcel's that the courier took back", async () => {
        const asha = await owner()
        const order = await placer.placedCod([{ piece, quantity: 2 }], KOLKATA, asha)
        const { fulfilment, awb } = await booked(order)
        await scanned(awb, "PICKED UP")
        await losing([FulfillmentWorkflowEvents.DELIVERY_CREATED], () =>
          markDelivered(order, fulfilment)
        )
        const refused = await ordered()
        const parcel = await booked(refused)
        await scanned(parcel.awb, "PICKED UP")
        // Shiprocket's timestamps count whole seconds: the next scan is a later one.
        await sleep(1_100)
        await scanned(parcel.awb, "RTO DELIVERED")
        const gone = new Error("Connection terminated unexpectedly")
        const refusal = jest
          .spyOn(container.resolve(Modules.PAYMENT), "capturePayment")
          .mockRejectedValueOnce(gone)

        advance(3 * HOUR + MINUTE)
        expect(await run()).toEqual(tried("failed", ...cashOf(order)))
        refusal.mockRestore()

        // Medusa cancels the payment of the whole order, and asks for what is left in a new one.
        for (const one of [order, refused]) await returned(one, 1)
        await eventsHaveRun()
        const collectionsOf = async (id: string) => {
          const fields = "fields=*payment_collections,*payment_collections.payments"
          return (await api.get(`/admin/orders/${id}?${fields}`, admin)).data.order
            .payment_collections
        }
        const cancelled = {
          status: "canceled",
          payments: [{ captured_at: null, canceled_at: expect.any(String) }],
        }
        const [, left] = await collectionsOf(order)
        expect(await collectionsOf(order)).toMatchObject([
          cancelled,
          { status: "not_paid", amount: 1499, payments: [] },
        ])
        expect(await collectionsOf(refused)).toMatchObject([cancelled, { status: "not_paid" }])

        for (const reports of [2, 3]) {
          advance(HOUR)
          expect(await run()).toEqual(tried("failed", ...cashOf(order)))
          const told = await sentry.reported(order, "order_id")
          expect(told).toHaveLength(reports)
          expect(told.at(-1)).toEqual({
            label: "cod_capture_failed",
            value: expect.stringMatching(/^The payment: pay_\w+ has been canceled\.$/),
          })
        }

        await api.post(
          `/admin/payment-collections/${left.id}/mark-as-paid`,
          { order_id: order },
          admin
        )
        expect(await recordedCaptures(container, order)).toEqual([1499])
        // The page goes on showing what the courier collected, once.
        expect(await pageOf(order, asha)).toMatchObject({
          payment_method: "cod",
          totals: { total_paise: 299_800 },
          refunds: [],
        })
        advance(HOUR)
        expect(await run()).toEqual([])
        expect(await sentry.reported(refused, "order_id")).toEqual([])
      })

      it("leaves cash that stopped half recorded to finish-capture once its 3 days are over, which records it once", async () => {
        const { order, fulfilment } = await deliveredUnannounced()
        const write = jest
          .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
          .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
        await expect(captureDeliveredCash(container, fulfilment)).rejects.toBeDefined()
        write.mockRestore()
        expect(await moneyOf(order)).toEqual({ payment_status: "captured", outstanding: 1598 })
        advance(3 * DAY + MINUTE)
        expect(await run()).toEqual([])

        const release = await holdLock(container, `cod-capture:${order}`)
        await expect(runFinishCapture(container, order)).rejects.toThrow(/under way in another run/)
        await release()
        const [payment] = await runFinishCapture(container, order)
        expect(payment).toMatch(/^pay_/)
        expect(await recordedCaptures(container, order)).toEqual([1598])
        expect(await moneyOf(order)).toEqual({ payment_status: "captured", outstanding: 0 })

        await expect(runFinishCapture(container, order)).rejects.toThrow(
          `Order ${order} records its payment already`
        )
        expect(await recordedCaptures(container, order)).toEqual([1598])
      })

      it("leaves a payment online that stopped half recorded to finish-capture once its 3 days are over, which writes what Medusa would have and asks Razorpay for nothing", async () => {
        const { order_id: order } = await placer.placedPrepaid([{ piece }], KOLKATA, await owner())
        await eventsHaveRun()
        const orders = container.resolve(Modules.ORDER)
        const [paid] = await orders.listOrderTransactions({ order_id: order })
        await orders.deleteOrderTransactions(paid!.id)
        expect(await moneyOf(order)).toEqual({ payment_status: "captured", outstanding: 1598 })
        advance(3 * DAY + MINUTE)
        expect(await run()).toEqual([])
        const asked = razorpay.asked.length

        await runFinishCapture(container, order)
        const [again] = await orders.listOrderTransactions({ order_id: order })
        for (const field of ["amount", "reference", "reference_id", "currency_code"] as const) {
          expect(again![field]).toEqual(paid![field])
        }
        expect(await recordedCaptures(container, order)).toEqual([1598])
        expect(await moneyOf(order)).toEqual({ payment_status: "captured", outstanding: 0 })
        expect(razorpay.asked).toHaveLength(asked)
      })

      it("records a payment online that Razorpay's event added to a half-made order from 10 minutes after its capture, once, and asks Razorpay for nothing", async () => {
        const order = await paidByEvent()
        const payments = () => snapshot(container, [["payment", ["*", "captures.*", "refunds.*"]]])
        const [before, asked] = [await payments(), razorpay.asked.length]
        advance(9 * MINUTE)
        expect(await run()).toEqual([])

        advance(2 * MINUTE)
        expect(await run()).toEqual(done(...paymentOf(order)))
        expect(await recordedCaptures(container, order)).toEqual([1598])
        expect(await moneyOf(order)).toEqual({ payment_status: "captured", outstanding: 0 })
        expect(await payments()).toEqual(before)
        expect(razorpay.asked).toHaveLength(asked)

        for (const later of [5 * MINUTE, 3 * HOUR, 2 * DAY]) {
          advance(later)
          expect(await run()).toEqual([])
        }
        expect(await recordedCaptures(container, order)).toEqual([1598])
        expect(errors.mock.calls).toEqual([])
      })

      it("reckons what a piece that comes back is owed from the whole payment, once the job has recorded it", async () => {
        const order = await paidByEvent()
        advance(11 * MINUTE)
        expect(await run()).toEqual(done(...paymentOf(order)))
        await scanned((await booked(order)).awb, "PICKED UP")

        await returned(order, 1)
        // Unrecorded, the shopper would owe the delivery's 99 rupees, in a payment collection of its own.
        expect(await moneyOf(order)).toEqual({ payment_status: "captured", outstanding: -1499 })
        const { data } = await api.get(
          `/admin/orders/${order}?fields=payment_collections.id`,
          admin
        )
        expect(data.order.payment_collections).toHaveLength(1)
      })

      it("records a payment online that was refunded meanwhile, in part or in full, once and with no second refund", async () => {
        const [inPart, inFull] = [await paidByEvent(), await paidByEvent()]
        await refunded(inPart, 100)
        await refunded(inFull, 1598)
        await eventsHaveRun()
        const refunds = () => razorpay.asked.filter(({ call }) => call.endsWith("/refund"))
        expect(refunds().map(({ body }) => body.amount)).toEqual([10_000, 159_800])

        advance(11 * MINUTE)
        expect(await run()).toEqual(done(...paymentOf(inPart, inFull)))
        for (const order of [inPart, inFull]) {
          expect(await recordedCaptures(container, order)).toEqual([1598])
          expect(await moneyOf(order)).toMatchObject({ outstanding: 0 })
        }
        advance(HOUR)
        expect(await run()).toEqual([])
        expect(refunds()).toHaveLength(2)
      })

      it("touches no payment online of an order that was cancelled, was made in Admin, or isn't its attempt's yet", async () => {
        const [cancelled, byHand, beingMade] = [
          await paidByEvent(),
          await paidByEvent(),
          await paidByEvent(),
        ]
        await api.post(`/admin/orders/${cancelled}/cancel`, {}, admin)
        await container.resolve(Modules.ORDER).updateOrders(byHand, { metadata: null })
        const { id } = await attemptOf(beingMade)
        await checkout.updatePaymentAttempts({ id, status: "settling", order_id: null })
        await eventsHaveRun()

        advance(11 * MINUTE)
        expect(await run()).toEqual(reported(beingMade))
        for (const order of [cancelled, byHand, beingMade]) {
          expect(await recordedCaptures(container, order)).toEqual([])
        }
        // That look kept that Razorpay has processed the cancellation's refund (ADR 0191), once.
        const before = await everything()
        advance(2 * MINUTE)
        expect(await run()).toEqual([])
        expect(await everything()).toEqual(before)

        // The reconciler finds the order, and the attempt names it.
        await checkout.updatePaymentAttempts({ id, status: "converted", order_id: beingMade })
        advance(5 * MINUTE)
        expect(await run()).toEqual(done(...paymentOf(beingMade)))
      })

      it("reports a payment online that it can't record with its order, records the others, tries it again an hour later, and leaves one that another run has in hand to that run", async () => {
        const [refused, fine, held] = [
          await paidByEvent(),
          await paidByEvent(),
          await paidByEvent(),
        ]
        const gone = new Error("Connection terminated unexpectedly")
        const write = jest
          .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
          .mockRejectedValueOnce(gone)
        const release = await holdLock(container, `cod-capture:${held}`)

        advance(11 * MINUTE)
        expect(await run()).toEqual([
          ...tried("failed", ...paymentOf(refused)),
          ...done(...paymentOf(fine)),
          ...tried("under_way", ...paymentOf(held)),
        ])
        write.mockRestore()
        const reports = async (order: string) => sentry.reported(order, "order_id")
        expect(await reports(refused)).toEqual([
          { label: "capture_not_recorded", value: gone.message },
        ])
        for (const order of [fine, held]) expect(await reports(order)).toEqual([])
        expect(await recordedCaptures(container, refused)).toEqual([])
        await release()

        advance(5 * MINUTE)
        expect(await run()).toEqual(done(...paymentOf(held)))
        advance(50 * MINUTE)
        expect(await run()).toEqual([])
        advance(5 * MINUTE)
        expect(await run()).toEqual(done(...paymentOf(refused)))
        for (const order of [refused, fine, held]) {
          expect(await recordedCaptures(container, order)).toEqual([1598])
        }
      })

      it("records the payment online that paid for the order, and leaves the one before it, which Razorpay wouldn't refund, to the reconciler", async () => {
        const orders = container.resolve(Modules.ORDER)
        /** Such an order, whose backend died before it had the second payment's transaction. */
        const unrecorded = async () => {
          const order = await paidAgain("razorpay", "refused")
          const [paid] = await orders.listOrderTransactions({ order_id: order })
          await orders.deleteOrderTransactions(paid!.id)
          expect(await moneyOf(order)).toMatchObject({ outstanding: 1598 })
          return { order, capture: paid!.reference_id }
        }
        const [byHand, byJob] = [await unrecorded(), await unrecorded()]

        expect(await runFinishCapture(container, byHand.order)).toHaveLength(1)
        advance(11 * MINUTE)
        expect(await run()).toEqual(done(...paymentOf(byJob.order)))
        for (const { order, capture } of [byHand, byJob]) {
          const recorded = await orders.listOrderTransactions({ order_id: order })
          expect(recorded).toMatchObject([
            { amount: 1598, reference: "capture", reference_id: capture },
          ])
          expect(await moneyOf(order)).toMatchObject({ outstanding: 0 })
        }

        advance(HOUR)
        expect(await run()).toEqual([])
        expect(await sentry.reported(byJob.order, "order_id")).toEqual([])

        // The operator tries to give the first payment back in Admin, which would write it on this
        // order: it is the reconciler's (ADR 0191).
        const fields = "fields=*payment_collections.payments"
        const { data } = await api.get(`/admin/orders/${byJob.order}?${fields}`, admin)
        const payments: { id: string; canceled_at: string | null }[] =
          data.order.payment_collections[0].payments
        const first = payments.find(({ canceled_at }) => canceled_at)!.id
        const attempts = await checkout.listPaymentAttempts({ status: "settling" })
        for (const one of attempts) razorpay.refundMode(one.razorpay_order_id!, "processed")
        const asked = razorpay.asked.length
        const given = await api.post(
          `/admin/payments/${first}/refund`,
          { amount: 1598 },
          { ...admin, validateStatus: () => true }
        )
        expect([given.status, given.data.message]).toEqual([
          400,
          "This payment was for an earlier try of the same bag, which made no order. The store gives it back by itself, so nothing was sent now.",
        ])
        expect(razorpay.asked).toHaveLength(asked)
        expect(await moneyOf(byJob.order)).toMatchObject({ outstanding: 0 })
      })

      it("asks nothing for the refund of a payment whose order was never made, and a note and an email for a refund of the one that stands", async () => {
        const order = await paidAgain("razorpay", "processed")
        await invoiced(order)
        const invoice = { kind: "invoice", status: "issued", refund_ref: null, total: 159_800 }

        advance(3 * HOUR + MINUTE)
        expect(await run()).toEqual([])
        expect(await correctEveryTaxDocument(container, order)).toEqual([])
        expect(await documentsOf(order)).toEqual([invoice])

        const fields = "fields=*payment_collections.payments"
        const { data } = await api.get(`/admin/orders/${order}?${fields}`, admin)
        const payments: { id: string; canceled_at: string | null }[] =
          data.order.payment_collections[0].payments
        const stands = payments.find(({ canceled_at }) => !canceled_at)!.id
        const answer = await api.post(`/admin/payments/${stands}/refund`, { amount: 500 }, admin)
        const refund: string = answer.data.payment.refunds[0].id
        await eventsHaveRun()
        expect(await documentsOf(order)).toEqual([
          invoice,
          { kind: "credit_note", status: "issued", refund_ref: refund, total: 50_000 },
        ])
        expect(await emailsAbout(container, refund)).toEqual({ "refund-initiated": SENT })
      })

      it("issues the note of an unpaid order's return, and reports nothing, though a payment online was refunded before the order was made", async () => {
        const order = await paidAgain("cod", "processed")
        await invoiced(order)
        await scanned((await booked(order)).awb, "PICKED UP")
        const { id } = await returned(order, 1)
        await eventsHaveRun()

        advance(3 * HOUR + MINUTE)
        expect(await run()).toEqual([])
        expect(await documentsOf(order)).toEqual([
          { kind: "invoice", status: "issued", refund_ref: null, total: 159_800 },
          { kind: "credit_note", status: "issued", refund_ref: id, total: 159_800 },
        ])
        await expect(runFinishCapture(container, order)).rejects.toThrow(
          `Order ${order} has no payment that reads Captured`
        )
      })

      it("counts an order in cash as its own alone while the reconciler gives back its bag's first payment, whose refund Razorpay had refused", async () => {
        const asha = await owner()
        const lines = [{ piece }]
        const order = await placer.paidAgain(container, lines, KOLKATA, asha, "cod", "refused")
        const own = { payment_method: "cod", totals: { total_paise: 159_800 }, refunds: [] }
        expect(await pageOf(order, asha)).toMatchObject(own)
        expect((await shipOrder(api, admin.headers, order)).data).toMatchObject({
          message: expect.stringContaining("Confirmed by phone"),
        })
        const { fulfilment, awb } = await booked(order)
        const [row] = await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id: order })
        expect(await readCourierOrder(row!.sr_order_id!)).toMatchObject({ payment_method: "COD" })

        // Razorpay takes refunds again: the reconciler gives the first payment back, on its attempt.
        const [first] = await checkout.listPaymentAttempts({ provider: "razorpay" })
        razorpay.refundMode(first!.razorpay_order_id!, "processed")
        advance(3 * MINUTE)
        await reconcilePaymentAttempts(container)
        await eventsHaveRun()
        expect(razorpay.refundsOf(first!.razorpay_order_id!)).toMatchObject([{ amount: 159_800 }])
        advance(11 * MINUTE)
        expect(await run()).toEqual([])
        await expect(runFinishCapture(container, order)).rejects.toThrow(
          `Order ${order} has no payment that reads Captured`
        )

        await scanned(awb, "PICKED UP")
        await markDelivered(order, fulfilment)
        await eventsHaveRun()
        expect(await recordedCaptures(container, order)).toEqual([1598])
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "payment",
          fields: ["id", "captured_at"],
          filters: { provider_id: "pp_cod_cod" },
        })
        expect(data).toMatchObject([{ captured_at: expect.anything() }])

        // A refund of the cash is the order's own.
        const upi = { amount: 500, note: "AXIS123456789012" }
        const answer = await api.post(`/admin/payments/${data[0]!.id}/refund`, upi, admin)
        await eventsHaveRun()
        expect(await pageOf(order, asha)).toMatchObject({
          ...own,
          refunds: [{ amount_paise: 50_000 }],
        })
        expect(await documentsOf(order)).toEqual([
          { kind: "invoice", status: "issued", refund_ref: null, total: 159_800 },
          {
            ...{ kind: "credit_note", status: "issued", total: 50_000 },
            refund_ref: answer.data.payment.refunds[0].id,
          },
        ])
        advance(3 * HOUR + MINUTE)
        expect(await run()).toEqual([])
        expect(await sentry.reported(order, "order_id")).toEqual([])
      })

      it("records a delivered order's cash once, though a cash payment stands beside it whose making failed before Medusa could cancel it", async () => {
        const { cartId, as } = await placer.pressedPay([{ piece }], KOLKATA, await owner())
        const cash = (total_paise: number) =>
          api.post(
            `/store/carts/${cartId}/payment-attempts`,
            { provider: "cod", total_paise },
            {
              headers: { ...as.headers, [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN },
              validateStatus: () => true,
            }
          )
        const read = jest
          .spyOn(container.resolve(Modules.PAYMENT), "retrievePaymentSession")
          .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
        expect((await cash(159_800)).status).toBe(500)
        read.mockRestore()

        // Medusa takes no other payment for that bag until it changes.
        const line = { variant_id: piece.variant_id, quantity: 1 }
        await api.post(`/store/carts/${cartId}/line-items`, line, as)
        const placed: string = (await cash(299_800)).data.order.id
        const { awb } = await booked(placed)
        await scanned(awb, "PICKED UP")
        await scanned(awb, "DELIVERED")
        await eventsHaveRun()
        expect(await recordedCaptures(container, placed)).toEqual([2998])
      })

      it("records nothing more and reports nothing when finish-capture recorded a payment online since the job read its order", async () => {
        const order = await paidByEvent()
        const locking = container.resolve(Modules.LOCKING)
        const execute = locking.execute.bind(locking)
        let first = true
        const late = jest.spyOn(locking, "execute").mockImplementation(async (key, job, times) => {
          if (first && key === `cod-capture:${order}`) {
            first = false
            await runFinishCapture(container, order)
          }
          return execute(key, job, times)
        })

        advance(11 * MINUTE)
        expect(await run()).toEqual(done(...paymentOf(order)))
        late.mockRestore()
        expect(first).toBe(false)
        expect(await recordedCaptures(container, order)).toEqual([1598])
        expect(errors.mock.calls).toEqual([])
      })

      it("never lets finish-capture record money that no payment reads as captured", async () => {
        const onItsWay = await ordered()
        await scanned((await booked(onItsWay)).awb, "PICKED UP")
        const { order: uncollected } = await deliveredUnannounced()
        const { order: cameBack } = await deliveredUnannounced()
        await returned(cameBack, 1)
        const none = await unannounced()
        await diedBeforePayment(none)
        await eventsHaveRun()
        const before = await everything()

        for (const order of [onItsWay, uncollected, cameBack, none]) {
          await expect(runFinishCapture(container, order)).rejects.toThrow(
            `Order ${order} has no payment that reads Captured`
          )
        }
        await expect(runFinishCapture(container, "order_01NOWHERE")).rejects.toThrow(
          "No order order_01NOWHERE"
        )
        expect(await everything()).toEqual(before)
      })

      it("leaves a credit note and a cash payment that another run has in hand to that run, waits no minute for it, and looks again at the next one", async () => {
        const { order: cash } = await deliveredUnannounced()
        const { order_id: tax } = await placer.placedPrepaid([{ piece }], KOLKATA, await owner())
        await invoiced(tax)
        await losing([PaymentEvents.REFUNDED], async () => {
          await refunded(tax, 100)
          await refunded(tax, 200)
        })
        advance(11 * MINUTE)
        expect(await run()).toHaveLength(2)
        const releases = [
          await holdLock(container, `cod-capture:${cash}`),
          await holdLock(container, `tax:${tax}`),
        ]

        advance(3 * HOUR)
        const started = Date.now()
        expect(await run()).toEqual(tried("under_way", ...cashOf(cash), ...taxOf(tax)))
        expect(Date.now() - started).toBeLessThan(10_000)
        for (const order of [cash, tax]) {
          expect(await sentry.reported(order, "order_id")).toEqual([])
        }
        for (const release of releases) await release()

        // Another order's note holds the numbers for the whole wait, which is half a minute, and the
        // order's second note would only wait as long again.
        const locking = container.resolve(Modules.LOCKING)
        const execute = locking.execute.bind(locking)
        const numbers = jest
          .spyOn(locking, "execute")
          .mockImplementation(async (key, job, times) => {
            if (String(key).startsWith("invoice:AKCN:")) {
              throw new MedusaError(MedusaError.Types.CONFLICT, "Timed-out acquiring lock.")
            }
            return execute(key, job, times)
          })
        advance(5 * MINUTE)
        expect(await run()).toEqual([...done(...cashOf(cash)), ...tried("failed", ...taxOf(tax))])
        numbers.mockRestore()
        expect(await sentry.reported(tax, "order_id")).toHaveLength(1)

        advance(HOUR)
        expect(await run()).toEqual(done(...taxOf(tax)))
        expect(await documentsOf(tax)).toHaveLength(3)
      })

      it("starts on no other order once it has gone on for 15 seconds, and the next run goes on", async () => {
        const [first, second] = [await unannounced(), await unannounced()]
        const module = container.resolve(Modules.NOTIFICATION)
        const send = module.createNotifications.bind(module)
        const slow = jest.spyOn(module, "createNotifications").mockImplementation((async (
          email: never
        ) => {
          const row = await send(email)
          advance(8_000)
          return row
        }) as never)

        advance(11 * MINUTE)
        try {
          expect(await run()).toEqual(done(...placedKeys(first)))
        } finally {
          slow.mockRestore()
        }
        expect(await run()).toEqual(done(...placedKeys(second)))
      })

      // The live store's first run after the release: its last 3 days' emails went before there was a
      // job, under the keys written out here.
      it("sends nothing again to anyone whose emails went, and then writes and reports nothing", async () => {
        const [parcel, cancelled] = [await ordered(), await ordered()]
        const { fulfilment, awb } = await booked(parcel)
        await scanned(awb, "PICKED UP")
        await api.post(`/admin/orders/${cancelled}/cancel`, {}, admin)
        const { order_id: online } = await placer.placedPrepaid([{ piece }], KOLKATA, await owner())
        const refund = await refunded(online, 100)
        const attempt = await unhonoured()
        await eventsHaveRun()
        const state = async () => {
          const { rows: emails } = await dbConnection.raw(
            "select idempotency_key, status, updated_at from notification order by idempotency_key"
          )
          const { rows: attempts } = await dbConnection.raw(
            "select id, updated_at from payment_attempt order by id"
          )
          return { emails, attempts }
        }
        const before = await state()
        const keys = [
          `cancelled:${cancelled}`,
          ...[parcel, cancelled, online].map((order) => `order-confirmed:${order}`),
          ...[parcel, cancelled, online].map((order) => `owner-order:${order}`),
          `payment-refunded-unavailable:${attempt}`,
          `refund:${refund}`,
          `shipped:${fulfilment}`,
        ]
        expect(
          before.emails.map(({ idempotency_key, status }: Record<string, string>) => [
            idempotency_key,
            status,
          ])
        ).toEqual(keys.sort().map((key) => [key, "success"]))
        errors.mockClear()
        warnings.mockClear()

        for (const later of [11 * MINUTE, 3 * HOUR, 2 * DAY]) {
          advance(later)
          expect(await run()).toEqual([])
        }
        expect(await state()).toEqual(before)
        expect([errors.mock.calls, warnings.mock.calls]).toEqual([[], []])
      })
    })
  },
})
