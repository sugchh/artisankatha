import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, PaymentWebhookEvents } from "@medusajs/framework/utils"
import { capturePaymentWorkflow, markPaymentCollectionAsPaid } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { noteCancelling } from "../../src/lib/cancelling-orders"
import { overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { runUndoCapture } from "../../src/lib/undo-capture"
import { LOCK_HELD } from "../../src/lib/locks"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { ShiprocketError, shiprocketClient } from "../../src/modules/shiprocket/client"
import { setupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CatalogFixture } from "../helpers/catalog"
import { eventsHaveRun, runLaterNow } from "../helpers/events"
import { halfMade } from "../helpers/half-made"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { inbox } from "../helpers/ses"
import { courierScan, readCourierOrder, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, shopper } from "../helpers/shopper"

jest.setTimeout(300_000)

// The money of an order from its making to its parcel and its end, where two rules of the store meet on
// it (ADRs 0169 to 0172), on the booted backend: what settle leaves for a cancellation, what a refund
// leaves for the parcel, and Cancel order beside Create shipment. What each rule does alone is in
// paid-attempts, refunds, parcel-money and half-made-order.

const KOLKATA = "700029"
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "order-money",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("the money of an order, where two rules meet", () => {
      let container: MedusaContainer
      let admin: Record<string, string>
      let storefront: Record<string, string>
      let fixture: CatalogFixture
      let place: OrderPlacer
      let operator: ReturnType<typeof operatorOf>
      let sentry: ReturnType<typeof recordSentry>
      let restoreClock: () => void
      let later = 0
      let pieces = 0

      /** A piece of its own for each order, at ₹1,499. */
      const piece = async () => {
        pieces += 1
        return createPiece(container, fixture, {
          handle: `order-money-${pieces}`,
          title: `Kantha stole ${pieces}`,
          sku: `KANTHA-ORD-${String(pieces).padStart(3, "0")}`,
          price: 1499,
          stocked: 10,
        })
      }
      /** An order by an account of its own: ₹1,598 for one piece, ₹2,998 for two. */
      const placedCod = async (email?: string) => {
        const who = await accountHolder(api, storefront, email)
        return place.placedCod([{ piece: await piece() }], KOLKATA, who)
      }
      const placedPrepaid = async (quantity = 1) => {
        const { email } = shopper()
        const who = await accountHolder(api, storefront, email)
        const lines = [{ piece: await piece(), quantity }]
        return { ...(await place.placedPrepaid(lines, KOLKATA, who)), email, who }
      }

      /** Create shipment or Resume shipment, whatever it answers, and the message of a refusal. */
      const ship = async (orderId: string) => {
        const { status, data } = await shipOrder(api, admin, orderId, { cod_confirmed: true })
        return { status, message: data?.message as string | undefined }
      }
      const cancel = async (orderId: string) => {
        const { status, data } = await operator.press(`/admin/orders/${orderId}/cancel`)
        return { status, message: data?.message as string | undefined }
      }
      const statusOf = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["status"],
          filters: { id: orderId },
        })
        return data[0]!.status
      }

      /** The courier scans the order's parcel, and Shiprocket's webhook for the scan reaches the store. */
      const scanned = async (orderId: string, ...statuses: string[]) => {
        const rows = await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id: orderId }, { order: { created_at: "DESC" } })
        const headers = { "x-api-key": String(process.env.SHIPROCKET_WEBHOOK_TOKEN) }
        for (const status of statuses) {
          const body = await courierScan(rows[0]!.awb!, status)
          await api.post("/webhooks/courier-events", body, { headers })
          await eventsHaveRun()
        }
      }

      /** Each of the order's shipments as Shiprocket holds it: the way it is paid, and whether it stands. */
      const parcelsOf = async (orderId: string) => {
        const rows = await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id: orderId }, { order: { created_at: "ASC" } })
        return Promise.all(
          rows.map(async ({ sr_order_id }) => {
            if (!sr_order_id) return "none"
            const { payment_method, status } = await readCourierOrder(sr_order_id)
            return `${payment_method} ${status}`
          })
        )
      }
      /** The order's tax documents, the oldest first: `invoice issued 1598`. */
      const documentsOf = async (orderId: string) =>
        (
          await container
            .resolve<InvoicingModuleService>(INVOICING_MODULE)
            .listTaxDocuments({ order_id: orderId }, { order: { issued_at: "ASC", seq: "ASC" } })
        ).map(({ kind, status, totals }) => `${kind} ${status} ${(totals?.total_paise ?? 0) / 100}`)
      /** What Razorpay gave back of an order, in rupees. */
      const givenBack = (razorpayOrder: string) =>
        razorpay.refundsOf(razorpayOrder).map(({ amount }) => amount / 100)

      /**
       * Stops the next call of a service's method until it is let go on, as a slow Shiprocket or a busy
       * database does: when it has come, and what lets it go on.
       */
      function held<Service extends object>(service: Service, method: keyof Service & string) {
        const calls = service as Record<string, (...asked: unknown[]) => Promise<unknown>>
        const call = calls[method]!.bind(service)
        let come: () => void = () => {}
        let goOn: () => void = () => {}
        const reached = new Promise<void>((resolve) => (come = resolve))
        const gate = new Promise<void>((resolve) => (goOn = resolve))
        const spy = jest.spyOn(calls, method).mockImplementationOnce(async (...asked) => {
          come()
          await gate
          return call(...asked)
        })
        return {
          reached,
          goOn: () => {
            goOn()
            spy.mockRestore()
          },
        }
      }
      /** Long enough for a press that nothing holds back to have ended. */
      const aMoment = () => new Promise((resolve) => setTimeout(resolve, 1_500))

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + later))
        jest
          .spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
          .mockImplementation(() => {})
        sentry = recordSentry()
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        place = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        fixture = await catalogFixture(container)
      })

      beforeEach(() => {
        later = 0
        razorpay.reset()
      })

      afterEach(() => eventsHaveRun())

      afterAll(async () => {
        restoreClock()
        jest.restoreAllMocks()
        await sentry.close()
      })

      describe("Cancel order beside Create shipment", () => {
        it("waits for the parcel that is being booked, and then leaves the order to it", async () => {
          const orderId = await placedCod()
          const pickup = held(shiprocketClient(), "requestPickup")
          const shipping = ship(orderId)
          await pickup.reached
          const cancelling = cancel(orderId)
          await aMoment()
          pickup.goOn()

          expect(await shipping).toMatchObject({ status: 200 })
          expect(await cancelling).toEqual({
            status: 400,
            message: "All fulfillments must be canceled before canceling an order",
          })
          expect(await statusOf(orderId)).toBe("pending")
          expect(await parcelsOf(orderId)).toEqual(["COD NEW"])
        })

        it("cancels the courier too when Create shipment stopped once it had booked one, in the same second or before", async () => {
          const refusedLabel = () =>
            jest
              .spyOn(shiprocketClient(), "generateLabel")
              .mockRejectedValueOnce(new ShiprocketError("refused", "Label could not be generated"))
          const [atOnce, before] = [await placedCod(), (await placedPrepaid()).order_id]

          const pickup = held(shiprocketClient(), "requestPickup")
          const label = refusedLabel()
          const shipping = ship(atOnce)
          await pickup.reached
          const cancelling = cancel(atOnce)
          await aMoment()
          pickup.goOn()
          expect((await shipping).message).toMatch(/^Generating the label failed/)
          expect((await cancelling).status).toBe(200)

          label.mockRejectedValueOnce(
            new ShiprocketError("refused", "Label could not be generated")
          )
          expect((await ship(before)).status).toBe(400)
          label.mockRestore()
          expect(await cancel(before)).toMatchObject({ status: 200 })

          for (const [orderId, way] of [
            [atOnce, "COD"],
            [before, "Prepaid"],
          ] as const) {
            expect(await statusOf(orderId)).toBe("canceled")
            expect(await parcelsOf(orderId)).toEqual([`${way} CANCELED`])
            expect(await documentsOf(orderId)).toEqual(["invoice cancelled 1598"])
          }
        })

        it("cancels nothing and gives nothing back while Shiprocket keeps the courier, and says so", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid()
          const courier = shiprocketClient()
          const label = jest
            .spyOn(courier, "generateLabel")
            .mockRejectedValueOnce(new ShiprocketError("refused", "Label could not be generated"))
          expect((await ship(order_id)).status).toBe(400)
          label.mockRestore()

          const kept = jest
            .spyOn(courier, "cancelOrder")
            .mockRejectedValueOnce(
              new ShiprocketError("unavailable", "the courier API is unavailable (cancel)")
            )
          expect(await cancel(order_id)).toEqual({
            status: 400,
            message: expect.stringMatching(
              /^Nothing was cancelled\. A courier is booked for this order as AK-\d+, and cancelling that at Shiprocket failed: the courier API is unavailable \(cancel\)\. Press Cancel order again, or cancel AK-\d+ in Shiprocket's panel first\.$/
            ),
          })
          kept.mockRestore()
          expect(await statusOf(order_id)).toBe("pending")
          expect(givenBack(razorpay_order_id)).toEqual([])

          expect(await cancel(order_id)).toMatchObject({ status: 200 })
          expect(await parcelsOf(order_id)).toEqual(["Prepaid CANCELED"])
          expect(givenBack(razorpay_order_id)).toEqual([1598])
        })

        it("is said to be waited for when a booking takes too long, and nothing is cancelled", async () => {
          const orderId = await placedCod()
          const locks = jest
            .spyOn(container.resolve(Modules.LOCKING), "execute")
            .mockRejectedValueOnce(new Error(LOCK_HELD))
          expect(await cancel(orderId)).toEqual({
            status: 400,
            message:
              "A shipment of this order is being created right now, so nothing was cancelled. Reload the order in a minute: once its parcel is booked, cancel the fulfilment first, which cancels the courier, and then the order.",
          })
          expect(locks.mock.calls[0]![0]).toBe(`shipment:${orderId}`)
          locks.mockRestore()
          expect(await statusOf(orderId)).toBe("pending")
        })

        it("when it came first, has Create shipment read that the order is cancelled, and book nothing", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid()
          const refund = held(container.resolve(Modules.PAYMENT), "refundPayment")
          const cancelling = cancel(order_id)
          await refund.reached
          const shipping = ship(order_id)
          await aMoment()
          refund.goOn()

          expect((await cancelling).status).toBe(200)
          expect(await shipping).toEqual({
            status: 400,
            message: expect.stringMatching(/is cancelled, and a cancelled order is not shipped$/),
          })
          expect(await parcelsOf(order_id)).toEqual([])
          expect(await documentsOf(order_id)).toEqual([])
          expect(givenBack(razorpay_order_id)).toEqual([1598])
        })

        it("whose backend died is the job's to finish: until then nothing of the order is shipped, or asked of the operator", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid()
          await eventsHaveRun()
          // The money went and the pieces are free, and the order still stands.
          const orders = container.resolve(Modules.ORDER)
          const gone = () => Promise.reject(new Error("Connection terminated unexpectedly"))
          const spies = [
            jest.spyOn(orders, "confirmOrderChange").mockImplementation(gone),
            jest.spyOn(orders, "deleteOrderChanges").mockImplementation(gone),
            jest.spyOn(orders, "deleteOrderTransactions").mockImplementation(gone),
          ]
          expect((await cancel(order_id)).status).toBe(500)
          for (const spy of spies) spy.mockRestore()
          await noteCancelling({ order_id, by: "user_operator" })
          // An error gave the pieces back to the order, and a dead backend doesn't.
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            ...{ entity: "order", fields: ["items.id"], filters: { id: order_id } },
          })
          const lines = data[0]!.items!.flatMap((item: { id: string } | null) =>
            item ? [item.id] : []
          )
          await container.resolve(Modules.INVENTORY).deleteReservationItemsByLineItem(lines)

          expect(await ship(order_id)).toEqual({
            status: 400,
            message: expect.stringMatching(
              /^Order #\d+ is being cancelled, so it isn't shipped\. The store finishes that by itself within a few minutes\.$/
            ),
          })
          expect(await documentsOf(order_id)).toEqual([])

          later = 11 * MINUTE
          expect(await runFollowUpJob(container)).toEqual([
            { key: `cancel:${order_id}`, outcome: "done" },
          ])
          expect(await statusOf(order_id)).toBe("canceled")
          expect(givenBack(razorpay_order_id)).toEqual([1598])
          expect(await sentry.reported(order_id, "order_id")).toEqual([])
        })
      })

      describe("a payment that Razorpay only authorized as its order was made", () => {
        it("is taken once and given back once, though the order is cancelled and Razorpay refuses the refund at first", async () => {
          const who = await accountHolder(api, storefront)
          const { as, started } = await place.pressedPay([{ piece: await piece() }], KOLKATA, who)
          const razorpayOrder = String(started.razorpay.order_id)
          const payment = razorpay.pay({ order_id: razorpayOrder, status: "authorized" })
          const confirm = `/store/payment-attempts/${started.attempt_id}/confirm`
          const { data: confirmed } = await api.post(confirm, {}, as)
          const orderId = String(confirmed.order.id)

          razorpay.refundMode(razorpayOrder, "refused")
          expect(await cancel(orderId)).toMatchObject({ status: 200 })
          razorpay.refundMode(razorpayOrder, "processed")
          // Razorpay speaks of the payment again: the attempt has its order, cancelled or not.
          const { body, headers } = razorpay.deliver("payment.captured", undefined, payment)
          await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
          await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
          expect(givenBack(razorpayOrder)).toEqual([])

          later = 11 * MINUTE
          expect(await runFollowUpJob(container)).toContainEqual({
            ...{ key: `refunds:${orderId}`, outcome: "done" },
          })
          await eventsHaveRun()
          // The store's last look at the attempt, once its 72 hours are over.
          later = 74 * HOUR
          await reconcilePaymentAttempts(container)

          const captures = razorpay.asked.filter(({ call }) => call.endsWith("/capture"))
          expect(captures).toHaveLength(1)
          expect(givenBack(razorpayOrder)).toEqual([1598])
          expect((await operator.moneyOf(orderId)).recorded).toEqual([
            "capture 1598",
            "refund -1598",
          ])
          expect(await sentry.reported(String(started.attempt_id))).toEqual([])
          expect(await sentry.reported(orderId, "order_id")).toEqual([])
        })

        it("isn't the store's while settle hasn't taken it, so no parcel leaves on it", async () => {
          const who = await accountHolder(api, storefront)
          const pressed = await place.pressedPay([{ piece: await piece() }], KOLKATA, who)
          razorpay.pay({ order_id: pressed.started.razorpay.order_id, status: "authorized" })
          // Medusa's own route, which the storefront never calls, makes the order with it as it stands.
          const complete = `/store/carts/${pressed.cartId}/complete`
          const orderId = String((await api.post(complete, {}, pressed.as)).data.order.id)

          expect(await ship(orderId)).toEqual({
            status: 400,
            message: expect.stringMatching(/the store holds ₹0 for it.*₹1,598 would never be paid/),
          })
          expect(await documentsOf(orderId)).toEqual([])
          later = 3 * MINUTE
          await reconcilePaymentAttempts(container)
          expect(await ship(orderId)).toMatchObject({ status: 200 })
          expect(await parcelsOf(orderId)).toEqual(["Prepaid NEW"])
        })
      })

      describe("an order whose backend died before its reservation and its payment", () => {
        it("gets its pieces from settle and its payment from Razorpay's event, is confirmed once, and leaves as Prepaid", async () => {
          const { order_id, razorpay_order_id, email } = await placedPrepaid()
          await eventsHaveRun()
          await dbConnection.raw("delete from notification where resource_id = ?", [order_id])
          const left = halfMade(container, dbConnection)
          await left.unsettled(order_id)
          await left.unreserved(order_id)
          await left.unpaid(order_id)
          await left.withoutPaymentLink(order_id)

          expect(await ship(order_id)).toMatchObject({
            ...{ status: 400, message: expect.stringMatching(/has no payment of its own/) },
          })
          later = 3 * MINUTE
          await reconcilePaymentAttempts(container)
          const { body, headers } = razorpay.deliver("order.paid")
          await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
          await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
          expect((await operator.moneyOf(order_id)).payments).toEqual([
            "razorpay_razorpay 1598 captured",
          ])

          later = 15 * MINUTE
          await runFollowUpJob(container)
          await eventsHaveRun()
          expect(await operator.moneyOf(order_id)).toMatchObject({
            ...{ outstanding: 0, recorded: ["capture 1598"] },
          })
          const confirmations = (await inbox(email)).filter(({ subject }) =>
            /^We've got your order/.test(subject)
          )
          // One from its placing, whose row the case took away, and one that the job sent.
          expect(confirmations).toHaveLength(2)

          expect(await ship(order_id)).toMatchObject({ status: 200 })
          expect(await parcelsOf(order_id)).toEqual(["Prepaid NEW"])
          expect(await documentsOf(order_id)).toEqual(["invoice issued 1598"])
          expect(givenBack(razorpay_order_id)).toEqual([])
          expect(await sentry.reported(order_id, "order_id")).toEqual([])
        })

        it("keeps no money in silence when the operator cancels it first, and gives it back once whoever does", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid()
          await eventsHaveRun()
          const left = halfMade(container, dbConnection)
          await left.unsettled(order_id)
          await left.unpaid(order_id)
          expect(await cancel(order_id)).toMatchObject({ status: 200 })
          expect(givenBack(razorpay_order_id)).toEqual([])

          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            ...{ entity: "order", fields: ["metadata"], filters: { id: order_id } },
          })
          const attempt = String(data[0]!.metadata!.attempt_id)
          later = 3 * MINUTE
          await reconcilePaymentAttempts(container)
          expect(await sentry.reported(attempt)).toEqual([
            {
              label: "razorpay_extra_payment",
              value:
                "Razorpay took a payment for an order that was cancelled before it was recorded: refund it in its dashboard",
            },
          ])

          // The operator refunds it there, and then Razorpay's event brings the payment after all.
          const paid = razorpay.deliver("order.paid")
          const { id } = JSON.parse(paid.body).payload.payment.entity
          razorpay.made(id, 159_800)
          await api.post("/hooks/payment/razorpay_razorpay", paid.body, { headers: paid.headers })
          await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
          later = 15 * MINUTE
          await runFollowUpJob(container)
          expect(givenBack(razorpay_order_id)).toEqual([1598])
        })
      })

      describe("an order paid online that gives money back before its parcel and after it", () => {
        it("adds up when an edit took a piece off, its refund went, and the other piece came back too", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid(2)
          await operator.edited(order_id, { quantity: 1 })
          expect((await operator.refund(order_id, 1499)).status).toBe(200)
          expect(await ship(order_id)).toMatchObject({ status: 200 })
          await scanned(order_id, "PICKED UP", "DELIVERED")
          await operator.returned(order_id, { goes: [1], locationId: fixture.warehouse_id })
          expect((await operator.refund(order_id, 1499)).status).toBe(200)

          expect(givenBack(razorpay_order_id)).toEqual([1499, 1499])
          expect(await operator.moneyOf(order_id)).toMatchObject({
            ...{ outstanding: 0, recorded: ["capture 2998", "refund -1499", "refund -1499"] },
          })
          later = 4 * HOUR
          await runFollowUpJob(container)
          await eventsHaveRun()
          expect(await documentsOf(order_id)).toEqual([
            "invoice issued 1499",
            "credit_note issued 1499",
          ])
        })

        it("adds up when a part had gone back before the edit, and the refund is for what Admin says is left", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid(2)
          expect((await operator.refund(order_id, 200)).status).toBe(200)
          await operator.edited(order_id, { quantity: 1 })
          expect(await operator.refund(order_id, 1499)).toMatchObject({
            status: 400,
            data: { message: expect.stringContaining("when it offers ₹1,499: refund ₹1,299.") },
          })
          expect((await operator.refund(order_id, 1000)).status).toBe(200)
          expect((await operator.refund(order_id, 299)).status).toBe(200)
          expect(givenBack(razorpay_order_id)).toEqual([200, 1000, 299])
          expect(await operator.moneyOf(order_id)).toMatchObject({ outstanding: 0 })
          expect(await ship(order_id)).toMatchObject({ status: 200 })
          expect(await documentsOf(order_id)).toEqual(["invoice issued 1499"])
        })

        it("comes to nothing when it is cancelled after an edit took a piece off, so Admin offers no more than went back", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid(2)
          await operator.edited(order_id, { quantity: 1 })
          expect((await cancel(order_id)).status).toBe(200)
          expect(givenBack(razorpay_order_id)).toEqual([2998])
          expect(await operator.moneyOf(order_id)).toMatchObject({
            ...{ outstanding: 0, recorded: ["capture 2998", "refund -2998"] },
          })
        })

        it("gives back the price of a piece once, though a part of it went before the parcel, and credits what the invoice charged", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid()
          expect((await operator.refund(order_id, 200)).status).toBe(200)
          expect(await ship(order_id)).toMatchObject({ status: 200 })
          await scanned(order_id, "PICKED UP", "DELIVERED")
          await operator.returned(order_id, { goes: [1], locationId: fixture.warehouse_id })

          // Admin offers the whole price again, as Medusa counts it.
          expect(await operator.refund(order_id, 1499)).toMatchObject({
            status: 400,
            data: { message: expect.stringContaining("when it offers ₹1,499: refund ₹1,299.") },
          })
          expect((await operator.refund(order_id, 1299)).status).toBe(200)
          expect(givenBack(razorpay_order_id)).toEqual([200, 1299])
          later = 4 * HOUR
          await runFollowUpJob(container)
          await eventsHaveRun()
          expect(await documentsOf(order_id)).toEqual([
            "invoice issued 1398",
            "credit_note issued 1299",
          ])
        })

        it("isn't shipped while nobody knows whether a refund went, and says that alone", async () => {
          const { order_id, razorpay_order_id } = await placedPrepaid()
          razorpay.refundMode(razorpay_order_id, "away")
          expect((await operator.refund(order_id, 500)).status).toBe(400)
          razorpay.refundMode(razorpay_order_id, "processed")
          expect(await ship(order_id)).toEqual({
            status: 400,
            message: expect.stringMatching(
              /^Order #\d+ has a refund of ₹500 that Razorpay hasn't answered for yet, so it isn't shipped now\./
            ),
          })
          later = 11 * MINUTE
          await runFollowUpJob(container)
          expect(await ship(order_id)).toMatchObject({ status: 200 })
          expect(await documentsOf(order_id)).toEqual(["invoice issued 1598"])
        })
      })

      describe("the part of an order paid online that was marked as paid", () => {
        /** An order of ₹3,097, ₹1,499 of which the shopper sent by UPI for a piece added since. */
        const partByUpi = async () => {
          const order = await placedPrepaid()
          await operator.edited(order.order_id, { quantity: 2 })
          expect((await (await operator.markAsPaid(order.order_id))()).status).toBe(200)
          return order
        }
        const emailsOf = async (email: string) =>
          (await inbox(email)).filter(({ subject }) => /refund/.test(subject))

        it("goes back by the operator's own transfer, whose UTR its email names, and no refund of it is made without one", async () => {
          const { order_id, razorpay_order_id, email } = await partByUpi()
          const provider = "pp_system_default"
          expect(await operator.refund(order_id, 1499, { provider })).toMatchObject({
            status: 400,
            data: {
              message:
                "This payment was marked as paid, so nobody sends it back by itself. Send the shopper the ₹1,499 by UPI first, if you haven't yet, then press Refund with only the transfer's UTR (12 to 22 letters and digits) as the note. Nothing was written down.",
            },
          })
          expect(await emailsOf(email)).toEqual([])

          const note = "AXIS123456789012"
          expect((await operator.refund(order_id, 1499, { provider, note })).status).toBe(200)
          expect(givenBack(razorpay_order_id)).toEqual([])
          const [told, ...more] = await emailsOf(email)
          expect(told!.text).toContain(`Its reference (UTR) is ${note}`)
          expect(more).toEqual([])
        })

        /** What the shopper reads once the order is cancelled: the email's words, and what the page gets. */
        const toldOfCancelled = async (order: Awaited<ReturnType<typeof partByUpi>>) => {
          const [sent] = (await inbox(order.email)).filter(({ subject }) => /cancel/.test(subject))
          const headers = { ...storefront, ...order.who }
          const path = `/store/customers/me/orders/${order.order_id}`
          const { data } = await api.get(path, { headers })
          return {
            email: String(sent?.text).replace(/\s+/g, " "),
            refunds: data.refunds as { amount_paise: number }[],
            owed: (data.refund_owed_paise ?? 0) / 100,
            by_upi: data.refund_by_upi_paise / 100,
          }
        }

        it("is told to the shopper of a cancelled order as money that comes by UPI, whether or not Razorpay's part has started, and no email says that it went", async () => {
          for (const mode of ["processed", "refused"] as const) {
            const went = mode === "processed"
            const order = await partByUpi()
            razorpay.refundMode(order.razorpay_order_id, mode)
            expect(await cancel(order.order_id)).toMatchObject({ status: 200 })
            const words = went
              ? "We've started a refund of ₹1,598 back to the account you paid from. We'll send the other ₹1,499 to you by UPI."
              : "The refund hasn't started yet: we'll email you as soon as it has. We'll send the other ₹1,499 to you by UPI."
            expect(await toldOfCancelled(order)).toEqual({
              email: expect.stringContaining(words),
              refunds: went ? [{ amount_paise: 159_800, started_on: expect.any(String) }] : [],
              owed: went ? 0 : 1598,
              by_upi: 1499,
            })

            razorpay.refundMode(order.razorpay_order_id, "processed")
            later = 11 * MINUTE
            await runFollowUpJob(container)
            await eventsHaveRun()
            expect((await emailsOf(order.email)).map(({ subject }) => subject)).toEqual(
              went ? [] : [expect.stringMatching(/^We've started your ₹1,598 refund for order/)]
            )
            expect(givenBack(order.razorpay_order_id)).toEqual([1598])
            later = 0
          }
        })

        it("isn't asked for again when it went back by UPI before the cancellation: its refund says so, and no email names it a second time", async () => {
          const order = await partByUpi()
          const sent = { provider: "pp_system_default", note: "AXIS123456789012" }
          expect((await operator.refund(order.order_id, 1499, sent)).status).toBe(200)
          expect(await cancel(order.order_id)).toMatchObject({ status: 200 })
          const told = await toldOfCancelled(order)
          expect(told).toMatchObject({ owed: 0, by_upi: 0 })
          expect(told.refunds).toEqual([
            { amount_paise: 149_900, started_on: expect.any(String), by_upi: true },
            { amount_paise: 159_800, started_on: expect.any(String) },
          ])
          expect(told.email).toContain(
            "We've started a refund of ₹1,598 back to the account you paid from."
          )
          expect(told.email).not.toMatch(/by UPI|3,097/)
          expect(givenBack(order.razorpay_order_id)).toEqual([1598])
        })

        it("is told to the operator when the order is cancelled, since only what Razorpay took goes back by itself", async () => {
          const { order_id, razorpay_order_id } = await partByUpi()
          expect(await cancel(order_id)).toMatchObject({ status: 200 })
          expect(givenBack(razorpay_order_id)).toEqual([1598])
          expect(await sentry.reported(order_id, "order_id")).toEqual([
            {
              label: "refund_failed",
              value:
                "₹1,499 of this cancelled order had been marked as paid, and nobody sends that back by itself. If the shopper paid it, send it to them by UPI",
            },
          ])
          later = 11 * MINUTE
          await runFollowUpJob(container)
          expect(await sentry.reported(order_id, "order_id")).toHaveLength(1)

          // Either payment's Refund says what is still the operator's to send, and what has gone.
          const note = "AXIS123456789012"
          for (const [amount, more] of [
            [1598, {}],
            [1499, { provider: "pp_system_default" }],
            [1499, { provider: "pp_system_default", note }],
          ] as const) {
            expect(await operator.refund(order_id, amount, more)).toMatchObject({
              status: 400,
              data: {
                message:
                  "This order is cancelled, and everything that was paid online for it has gone back. The other ₹1,499 had been marked as paid, and nobody sends that by itself: if you haven't yet, send it to the shopper by UPI, and write to them with the UTR. Nothing was sent now.",
              },
            })
          }
          expect(givenBack(razorpay_order_id)).toEqual([1598])
        })

        it("is told to the operator once too when Cancel order stopped after Medusa had written its refund, whoever finishes it", async () => {
          for (const finishes of ["the job", "a second press"] as const) {
            const { order_id, razorpay_order_id } = await partByUpi()
            jest
              .spyOn(container.resolve(Modules.ORDER), "createOrderChange")
              .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
            expect((await cancel(order_id)).status).toBe(500)
            expect(givenBack(razorpay_order_id)).toEqual([1598])
            expect(await sentry.reported(order_id, "order_id")).toEqual([])
            if (finishes === "a second press") {
              expect((await cancel(order_id)).status).toBe(200)
            }
            await runFollowUpJob(container)
            await runFollowUpJob(container)
            expect(await sentry.reported(order_id, "order_id")).toEqual([
              {
                label: "refund_failed",
                value: expect.stringMatching(
                  /^₹1,499 of this cancelled order had been marked as paid/
                ),
              },
            ])
          }
        })
      })

      it("a cancelled cash order that was marked as paid before its parcel says that the money goes back by UPI, never that it went", async () => {
        const { email } = shopper()
        const orderId = await placedCod(email)
        await operator.edited(orderId, { quantity: 2 })
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.id", "payment_collections.status"],
          filters: { id: orderId },
        })
        const open = data[0]?.payment_collections?.find(
          (one: { status: string } | null) => one?.status === "not_paid"
        )
        // As Admin's Mark as paid did before it waited for the parcel.
        await markPaymentCollectionAsPaid(container).run({
          input: { order_id: orderId, payment_collection_id: String(open?.id) },
        })
        expect(await cancel(orderId)).toMatchObject({ status: 200 })
        const [told] = (await inbox(email)).filter(({ subject }) => /cancel/.test(subject))
        const text = String(told?.text).replace(/\s+/g, " ")
        expect(text).toContain("You paid ₹3,097, and all of it goes back to you by UPI.")
        expect(text).not.toMatch(/We've sent|we'll email/)
      })

      it("a cancelled cash order whose cash nobody ever paid asks for no transfer once undo-capture took it back", async () => {
        const orderId = await placedCod()
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.id"],
          filters: { id: orderId },
        })
        // As Admin's Capture payment did before it waited for the parcel.
        const payment_id = String(data[0]?.payment_collections?.[0]?.payments?.[0]?.id)
        await capturePaymentWorkflow(container).run({ input: { payment_id } })
        expect(await cancel(orderId)).toMatchObject({ status: 200 })
        later = 11 * MINUTE
        expect(await runFollowUpJob(container)).toContainEqual({
          ...{ key: `refunds:${orderId}`, outcome: "failed" },
        })

        await runUndoCapture(container, orderId)
        expect(await operator.moneyOf(orderId)).toMatchObject({ recorded: [] })
        later = 2 * HOUR
        expect(await runFollowUpJob(container)).toEqual([])
        expect(await sentry.reported(orderId, "order_id")).toHaveLength(1)
        expect(await statusOf(orderId)).toBe("canceled")
      })
    })
  },
})
