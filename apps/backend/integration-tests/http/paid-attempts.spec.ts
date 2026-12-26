import {
  CLIENT_IP_HEADER,
  PaymentAttemptResponse,
  TURNSTILE_TOKEN_HEADER,
  toPaise,
  type PaymentAttemptDTO,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, PaymentWebhookEvents } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { settlePaidOrder } from "../../src/lib/settle-paid-order"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import { CHECKOUT_EVENTS } from "../../src/modules/checkout/attempt"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { runCompareRazorpay } from "../../src/scripts/compare-razorpay"
import { runRefundAttempt } from "../../src/scripts/refund-attempt"
import { setupStore } from "../../src/scripts/setup-store"
import { settlePaymentAttemptWorkflow } from "../../src/workflows/checkout/settle-payment-attempt"
import { startPaymentAttemptWorkflow } from "../../src/workflows/checkout/start-payment-attempt"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun, forgetLater, runLaterNow, tryAgainNow } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, recordedCaptures, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { sentWith } from "../helpers/ses"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// What becomes of the money of a payment attempt, however its payment and its bag met (ADR 0190):
// the booted backend, a bag and an account of its own for each case, and Razorpay's stand-in in the
// process, whose books say what the store holds. Each case ends with an order that the money stands
// for, or with the money given back once, or with the operator told. The job that finishes late
// payments is run by the case, on a clock that it moves forward.

const KOLKATA = "700029"
const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Past the 72 hours after its deadline in which a payment can still settle an attempt. */
const AFTER_THE_WINDOW = 73 * HOUR

const razorpay = standInRazorpay()
standInShiprocket()

type Caller = Readonly<{ headers: Record<string, string> }>
type HttpError = {
  config?: { method?: string; url?: string }
  response?: { status?: number; data?: unknown }
}
type Pressed = Awaited<ReturnType<OrderPlacer["pressedPay"]>> & Readonly<{ email: string }>

medusaIntegrationTestRunner({
  moduleName: "paid-attempts",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("the money of a payment attempt", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let storefront: Record<string, string>
      let admin: Caller
      let placer: OrderPlacer
      let piece: CreatedPiece
      let other: CreatedPiece
      /** A sari whose price can cross ₹2,625, where its GST goes from 5% to 18%. */
      let sari: CreatedPiece
      let restoreClock: () => void = () => {}
      let offset = 0
      let sentry: ReturnType<typeof recordSentry>
      let errors: jest.SpyInstance

      const advance = (ms: number) => {
        offset += ms
      }
      const row = async (id: string) => (await checkout.listPaymentAttempts({ id }))[0]!
      const visit = async (id: string) =>
        (await reconcilePaymentAttempts(container)).filter(({ attempt_id }) => attempt_id === id)

      /** Pay pressed by an account of its own, and the address its emails go to. */
      async function pressedPay(of = piece): Promise<Pressed> {
        const { email } = shopper()
        const who = await accountHolder(api, storefront, email)
        return { ...(await placer.pressedPay([{ piece: of }], KOLKATA, who)), email }
      }

      /** Pay, or Place order, pressed for the bag as it now stands: the answer, whatever it is. */
      async function press(
        { cartId, as }: Pick<Pressed, "cartId" | "as">,
        provider: PaymentProvider = "razorpay"
      ) {
        const { data: shown } = await api.get(`/store/carts/${cartId}?fields=total`, as)
        const from = { [CLIENT_IP_HEADER]: clientIp(), [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN }
        return api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider, total_paise: toPaise(Number(shown.cart.total)) },
          { headers: { ...as.headers, ...from }, validateStatus: () => true }
        )
      }
      const pressAgain = async (
        pressed: Pressed,
        provider?: PaymentProvider
      ): Promise<PaymentAttemptDTO> =>
        PaymentAttemptResponse.parse((await press(pressed, provider)).data)

      const confirm = async (attemptId: string, as: Caller): Promise<PaymentAttemptDTO> =>
        PaymentAttemptResponse.parse(
          (await api.post(`/store/payment-attempts/${attemptId}/confirm`, {}, as)).data
        )

      /** A second piece goes into the bag and comes out again, as in another tab. */
      async function changedAndPutBack({ cartId, as }: Pressed): Promise<void> {
        const line = { variant_id: other.variant_id, quantity: 1 }
        const { data } = await api.post(`/store/carts/${cartId}/line-items`, line, as)
        const added = data.cart.items.find(
          ({ variant_id }: { variant_id: string }) => variant_id === other.variant_id
        )
        await api.delete(`/store/carts/${cartId}/line-items/${added.id}`, as)
      }

      /** The orders a cart became. */
      async function ordersOf(cartId: string): Promise<string[]> {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order_cart",
          fields: ["order_id"],
          filters: { cart_id: cartId },
        })
        return data.map(({ order_id }) => String(order_id))
      }

      /** What Razorpay gave back of an order's payments: each refund's amount and receipt. */
      const givenBack = (orderId: string) =>
        razorpay.refundsOf(orderId).map(({ amount, receipt }) => ({ amount, receipt }))

      const refundEmails = (email: string) => sentWith(email, "payment-refunded-unavailable")

      /** How many times Razorpay was asked to capture a payment. */
      const capturesAsked = () =>
        razorpay.asked.filter(({ call }) => call.endsWith("/capture")).length

      /** What an order's own payments say, and what its transactions record as captured. */
      async function moneyOf(orderId: string) {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.captured_at"],
          filters: { id: orderId },
        })
        const order = data[0] as unknown as {
          payment_collections: { payments: { captured_at: unknown }[] }[]
        }
        return {
          captured: order.payment_collections.flatMap(({ payments }) =>
            payments.map(({ captured_at }) => captured_at !== null)
          ),
          recorded: await recordedCaptures(container, orderId),
        }
      }
      const TAKEN_ONCE = { captured: [true], recorded: [1598] }

      /** Razorpay's delivery about a payment, sent to the store's route as Razorpay sends it. */
      async function deliver(
        event: string,
        about?: ReturnType<typeof razorpay.pay>
      ): Promise<number> {
        const { body, headers } = razorpay.deliver(event, undefined, about)
        return (await api.post("/hooks/payment/razorpay_razorpay", body, { headers })).status
      }
      const medusaHears = () => runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
      /**
       * The store's own answer to the deliveries that wait in Redis, now. It waits 2 seconds alone, so
       * on a busy machine it may have run already.
       */
      async function storeHears(): Promise<void> {
        await runLaterNow(container, CHECKOUT_EVENTS.razorpay_paid).catch((error: Error) => {
          if (!/waits in Redis/.test(error.message)) throw error
        })
        await eventsHaveRun()
      }
      /** The deliveries so far are Medusa's alone to answer: the store's own answer is lost. */
      const onlyMedusaHears = async () => {
        await forgetLater(container, CHECKOUT_EVENTS.razorpay_paid)
        await medusaHears()
      }

      /**
       * The next making of an order fails once Razorpay's money was taken, as when the database goes
       * away: Medusa undoes the order and asks Razorpay to give the payment back.
       */
      const failTheNextMaking = () =>
        jest
          .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
          .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))

      const labels = async (attemptId: string) =>
        (await sentry.reported(attemptId)).map(({ label }) => label)

      beforeAll(async () => {
        // An answer a case didn't expect fails it in words: the client's own error holds its request and
        // response, which Jest's worker can't pass to the runner.
        api.interceptors.response.use(undefined, ({ config, response }: HttpError) => {
          const said = JSON.stringify(response?.data)
          throw new Error(`${config?.method} ${config?.url} answered ${response?.status}: ${said}`)
        })
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        sentry = recordSentry()
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = { headers: await signInOperator(container, api) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        const fixture = await catalogFixture(container)
        const stocked = { stocked: 50 }
        piece = await createPiece(container, fixture, {
          ...{ handle: "paid-stole", title: "Kantha Stole", sku: "KANTHA-STO-001", price: 1499 },
          ...stocked,
        })
        other = await createPiece(container, fixture, {
          ...{ handle: "paid-cover", title: "Kantha Cover", sku: "KANTHA-CUS-001", price: 499 },
          ...stocked,
        })
        sari = await createPiece(container, fixture, {
          ...{ handle: "paid-sari", title: "Kantha Sari", sku: "KANTHA-SAR-001", price: 2499 },
          ...stocked,
        })
      })

      beforeEach(() => {
        offset = 0
        razorpay.reset()
        errors.mockClear()
      })

      // An order's emails still on their way would meet the next case's database, and a delivery that
      // still waits would meet its attempt: the stand-in numbers its orders anew for each case.
      afterEach(async () => {
        await forgetLater(container, CHECKOUT_EVENTS.razorpay_paid)
        await forgetLater(container, PaymentWebhookEvents.WebhookReceived)
        await eventsHaveRun()
      })

      afterAll(async () => {
        restoreClock()
        errors.mockRestore()
        await sentry.close()
      })

      describe("a bag that was changed and put back", () => {
        it("makes the order when Pay is pressed again: a new payment is started, and the old one's is gone", async () => {
          const pressed = await pressedPay()
          const { cartId, as, started } = pressed
          await changedAndPutBack(pressed)

          const again = await pressAgain(pressed)
          expect(again.attempt_id).not.toBe(started.attempt_id)
          expect(again.razorpay!.order_id).not.toBe(started.razorpay.order_id)
          expect(await row(started.attempt_id)).toMatchObject({
            status: "expired",
            end_reason: "superseded",
          })

          razorpay.pay({ order_id: again.razorpay!.order_id })
          const confirmed = await confirm(again.attempt_id, as)
          expect(confirmed.status).toBe("converted")
          expect(await ordersOf(cartId)).toEqual([confirmed.order!.id])
          expect(givenBack(again.razorpay!.order_id)).toEqual([])
        })

        it("gives a payment back at once that came while it was changed, and says why", async () => {
          const pressed = await pressedPay()
          const { cartId, as, started, email } = pressed
          await changedAndPutBack(pressed)
          razorpay.pay({ order_id: started.razorpay.order_id })

          expect((await confirm(started.attempt_id, as)).status).toBe("refund_pending")
          expect(await ordersOf(cartId)).toEqual([])
          const whole = { amount: 159800, receipt: `late_${started.attempt_id}` }
          expect(givenBack(started.razorpay.order_id)).toEqual([whole])
          await eventsHaveRun()
          const [told, ...more] = await refundEmails(email)
          expect(told!.text).toContain("Your bag changed while you paid")
          expect(more).toEqual([])
          expect(await sentry.reported(started.attempt_id)).toEqual([])
        })

        it("gives back the payment of an attempt that this left settling before the store looked for it", async () => {
          const pressed = await pressedPay()
          const { started } = pressed
          await changedAndPutBack(pressed)
          razorpay.pay({ order_id: started.razorpay.order_id })
          const last_error = "Payment sessions are required to complete cart"
          await checkout.updatePaymentAttempts({
            ...{ id: started.attempt_id, status: "settling", last_error },
          })

          advance(3 * MINUTE)
          expect(await visit(started.attempt_id)).toHaveLength(1)
          expect((await row(started.attempt_id)).status).toBe("refund_pending")
          expect(givenBack(started.razorpay.order_id)).toHaveLength(1)
          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect((await row(started.attempt_id)).status).toBe("refunded")
          expect(givenBack(started.razorpay.order_id)).toHaveLength(1)
        })
      })

      describe("a second press of Pay", () => {
        /** The attempt that a second press answers with, once the bag went through a change. */
        const pressedAfter = async (change: (pressed: Pressed) => Promise<unknown>) => {
          const pressed = await pressedPay()
          await change(pressed)
          const { attempt_id } = await pressAgain(pressed)
          return attempt_id === pressed.started.attempt_id ? "the same" : "a new one"
        }

        it("answers the attempt it had while the bag keeps its payment session: delivery chosen again, another address put back", async () => {
          const deliveryAgain = async ({ cartId, as }: Pressed) => {
            const { data } = await api.get(`/store/shipping-options?cart_id=${cartId}`, as)
            const method = { option_id: data.shipping_options[0].id }
            await api.post(`/store/carts/${cartId}/shipping-methods`, method, as)
          }
          const movedAndBack = async ({ cartId, as }: Pressed) => {
            const path = `/store/carts/${cartId}`
            const { data } = await api.get(`${path}?fields=shipping_address.phone`, as)
            const { phone } = data.cart.shipping_address
            for (const away of [{ city: "Mumbai", province: "in-mh", postal_code: "400001" }, {}]) {
              await api.post(path, { shipping_address: checkoutAddress({ phone, ...away }) }, as)
            }
          }
          expect(await pressedAfter(async () => {})).toBe("the same")
          expect(await pressedAfter(deliveryAgain)).toBe("the same")
          expect(await pressedAfter(movedAndBack)).toBe("the same")
        })

        it("starts a new one once anything moved the total, though it is back where it was: a promotion, or a price", async () => {
          await api.post(
            "/admin/promotions",
            {
              ...{ code: "PUJO", type: "standard", status: "active" },
              ...{ is_automatic: false, is_tax_inclusive: true },
              application_method: {
                ...{ type: "percentage", target_type: "items", allocation: "across", value: 10 },
              },
            },
            admin
          )
          const promotion = async ({ cartId, as }: Pressed) => {
            const path = `/store/carts/${cartId}/promotions`
            await api.post(path, { promo_codes: ["PUJO"] }, as)
            await api.delete(path, { ...as, data: { promo_codes: ["PUJO"] } })
          }
          /** The operator's price, which a bag takes at its next change. */
          const price = async ({ cartId, as }: Pressed, amount: number) => {
            const path = `/admin/products/${piece.product_id}/variants/${piece.variant_id}`
            await api.post(path, { prices: [{ currency_code: "inr", amount }] }, admin)
            const { data } = await api.get(`/store/carts/${cartId}?fields=items.id`, as)
            const line = `/store/carts/${cartId}/line-items/${data.cart.items[0].id}`
            await api.post(line, { quantity: 1 }, as)
          }
          expect(await pressedAfter(promotion)).toBe("a new one")
          expect(
            await pressedAfter(async (pressed) => {
              await price(pressed, 1599)
              await price(pressed, 1499)
            })
          ).toBe("a new one")
        })
      })

      describe("a payment that Razorpay only authorized", () => {
        /** Pay pressed, and a payment that Razorpay holds and hasn't captured. */
        async function authorized() {
          const pressed = await pressedPay()
          const { order_id } = pressed.started.razorpay
          return { ...pressed, order_id, held: razorpay.pay({ order_id, status: "authorized" }) }
        }

        it("is captured before its order is made, once, and the order records it", async () => {
          const { as, started, held } = await authorized()

          const confirmed = await confirm(started.attempt_id, as)
          expect(confirmed.status).toBe("converted")
          expect(held.status).toBe("captured")
          expect(capturesAsked()).toBe(1)
          expect(await moneyOf(confirmed.order!.id)).toEqual(TAKEN_ONCE)
        })

        it("makes no order while Razorpay refuses the capture, tells the operator, and makes it once Razorpay takes it", async () => {
          const { cartId, as, started, order_id, held } = await authorized()
          razorpay.captureFault(order_id, "refused")

          expect((await confirm(started.attempt_id, as)).status).toBe("settling")
          expect(await ordersOf(cartId)).toEqual([])
          expect(held.status).toBe("authorized")
          expect(await sentry.reported(started.attempt_id)).toEqual([
            { label: "settle_failed", value: expect.stringMatching(/can't capture this payment/) },
          ])

          advance(3 * MINUTE)
          await visit(started.attempt_id)
          const settled = await row(started.attempt_id)
          expect(settled.status).toBe("converted")
          expect(await moneyOf(String(settled.order_id))).toEqual(TAKEN_ONCE)
        })

        it("makes the order at once when Razorpay's answer to the capture is lost, and later when the capture never reached it", async () => {
          const lost = await authorized()
          razorpay.captureFault(lost.order_id, "unheard")
          const confirmed = await confirm(lost.started.attempt_id, lost.as)
          expect(confirmed.status).toBe("converted")
          expect(capturesAsked()).toBe(1)
          expect(await moneyOf(confirmed.order!.id)).toEqual(TAKEN_ONCE)

          const unheard = await authorized()
          razorpay.captureFault(unheard.order_id, "away")
          expect((await confirm(unheard.started.attempt_id, unheard.as)).status).toBe("settling")
          expect(await ordersOf(unheard.cartId)).toEqual([])
          advance(3 * MINUTE)
          await visit(unheard.started.attempt_id)
          expect(await row(unheard.started.attempt_id)).toMatchObject({ status: "converted" })
          expect(unheard.held.status).toBe("captured")
        })

        it("is captured before its order when Razorpay's event says so and no browser comes back", async () => {
          const { cartId, started, held } = await authorized()

          expect(await deliver("payment.authorized")).toBe(200)
          // Medusa would make the order with the payment as it stands, so it never hears of this one.
          await expect(medusaHears()).rejects.toThrow(/no .* waits in Redis/)
          await storeHears()

          const [orderId, ...more] = await ordersOf(cartId)
          expect(more).toEqual([])
          expect(held.status).toBe("captured")
          expect(await moneyOf(orderId!)).toEqual(TAKEN_ONCE)
          expect((await row(started.attempt_id)).status).toBe("converted")
        })

        it("is captured and recorded on an order that Medusa's own route made with it, and until then the operator hears of it", async () => {
          const { cartId, as, started, order_id, held } = await authorized()
          const { data } = await api.post(`/store/carts/${cartId}/complete`, {}, as)
          const orderId = String(data.order.id)
          expect(await moneyOf(orderId)).toEqual({ captured: [false], recorded: [] })
          razorpay.captureFault(order_id, "refused")

          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect(await row(started.attempt_id)).toMatchObject({
            ...{ status: "settling", order_id: orderId },
          })
          expect(await labels(started.attempt_id)).toEqual(["payment_not_captured"])

          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect((await row(started.attempt_id)).status).toBe("converted")
          expect(held.status).toBe("captured")
          expect(await moneyOf(orderId)).toEqual(TAKEN_ONCE)
        })

        it("records on the order a capture that Razorpay made by itself after the order was made", async () => {
          const { cartId, as, started, held } = await authorized()
          const { data } = await api.post(`/store/carts/${cartId}/complete`, {}, as)
          held.status = "captured"

          expect((await confirm(started.attempt_id, as)).status).toBe("converted")
          expect(await moneyOf(String(data.order.id))).toEqual(TAKEN_ONCE)
          expect(capturesAsked()).toBe(0)
        })

        it("goes back when its bag changed: it is captured first, since Razorpay refunds no other", async () => {
          const { cartId, as, started, order_id, held } = await authorized()
          const line = { variant_id: other.variant_id, quantity: 1 }
          await api.post(`/store/carts/${cartId}/line-items`, line, as)

          expect((await confirm(started.attempt_id, as)).status).toBe("refund_pending")
          const whole = { amount: 159800, receipt: `late_${started.attempt_id}` }
          expect(givenBack(order_id)).toEqual([whole])
          expect(held.status).toBe("refunded")
          expect(await labels(started.attempt_id)).toEqual([])
        })

        it("makes one order, captured once, when the shopper, Razorpay and the job all ask at once", async () => {
          const { cartId, as, started } = await authorized()
          await deliver("payment.authorized")
          advance(3 * MINUTE)

          await Promise.all([
            confirm(started.attempt_id, as),
            confirm(started.attempt_id, as),
            storeHears(),
            reconcilePaymentAttempts(container),
          ])

          const orders = await ordersOf(cartId)
          expect(orders).toHaveLength(1)
          expect(await moneyOf(orders[0]!)).toEqual(TAKEN_ONCE)
          expect(capturesAsked()).toBe(1)
          expect(givenBack(started.razorpay.order_id)).toEqual([])
        })
      })

      describe("an order whose making failed after Razorpay's money was taken", () => {
        it("ends its attempt with the refund that Medusa made, tells the shopper so, and is never given back twice", async () => {
          const { cartId, as, started, email } = await pressedPay()
          const { order_id } = started.razorpay
          razorpay.pay({ order_id })
          const write = failTheNextMaking()

          const confirmed = await confirm(started.attempt_id, as)
          write.mockRestore()
          expect(confirmed).toMatchObject({
            ...{ status: "refund_pending", order: null, refund_reason: "order_not_made" },
          })
          expect(await ordersOf(cartId)).toEqual([])
          const medusas = [{ amount: 159800, receipt: expect.stringMatching(/^ref_/) }]
          expect(givenBack(order_id)).toEqual(medusas)
          expect(await labels(started.attempt_id)).toEqual(["settle_failed"])
          await eventsHaveRun()
          const [told, ...more] = await refundEmails(email)
          expect(told!.text).toContain("We couldn't make your order")
          expect(more).toEqual([])

          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect(await row(started.attempt_id)).toMatchObject({
            ...{ status: "refunded", refund_status: "processed", utr_or_arn: expect.any(String) },
          })
          expect(givenBack(order_id)).toEqual(medusas)
          expect(await labels(started.attempt_id)).toEqual(["settle_failed"])
        })

        it("ends its attempt with a refund whose answer Medusa never got, and the shopper hears of it", async () => {
          const { as, started, email } = await pressedPay()
          const { order_id } = started.razorpay
          razorpay.pay({ order_id })
          razorpay.refundMode(order_id, "unheard")
          const write = failTheNextMaking()
          const confirmed = await confirm(started.attempt_id, as)
          write.mockRestore()

          expect(confirmed).toMatchObject({
            ...{ status: "refund_pending", refund_reason: "order_not_made" },
          })
          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect((await row(started.attempt_id)).status).toBe("refunded")
          expect(givenBack(order_id)).toHaveLength(1)
          await eventsHaveRun()
          expect(await refundEmails(email)).toHaveLength(1)
        })

        it("ends its attempt too when Razorpay's event made the order, and the operator hears of it once", async () => {
          const { cartId, started, email } = await pressedPay()
          const payment = razorpay.pay({ order_id: started.razorpay.order_id })
          const write = failTheNextMaking()
          await deliver("order.paid")
          await onlyMedusaHears()
          write.mockRestore()
          expect(await ordersOf(cartId)).toEqual([])
          expect((await row(started.attempt_id)).status).toBe("active")

          // Razorpay sends another event of the same payment. Medusa made a second Razorpay order for
          // the bag meanwhile, so the payment is named.
          await deliver("payment.captured", payment)
          await storeHears()
          expect((await row(started.attempt_id)).status).toBe("refund_pending")
          expect(givenBack(started.razorpay.order_id)).toHaveLength(1)
          expect(await labels(started.attempt_id)).toEqual(["settle_failed"])
          await eventsHaveRun()
          expect((await refundEmails(email))[0]!.text).toContain("We couldn't make your order")
        })

        it("is given back by the store when Medusa's refund was refused, and says that the order wasn't made", async () => {
          const { as, started, email } = await pressedPay()
          const { order_id } = started.razorpay
          razorpay.pay({ order_id })
          razorpay.refundMode(order_id, "refused")
          const write = failTheNextMaking()
          expect((await confirm(started.attempt_id, as)).status).toBe("settling")
          write.mockRestore()

          razorpay.refundMode(order_id, "processed")
          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect(givenBack(order_id)).toEqual([
            { amount: 159800, receipt: `late_${started.attempt_id}` },
          ])
          await eventsHaveRun()
          const [told] = await refundEmails(email)
          expect(told!.text).toContain("We couldn't make your order")
          expect(told!.text).not.toContain("Your bag changed while you paid")
        })

        it("tells the operator when Razorpay fails Medusa's refund afterwards, and refund-attempt gives it back once", async () => {
          const { as, started } = await pressedPay()
          const { order_id } = started.razorpay
          const paid = razorpay.pay({ order_id })
          const write = failTheNextMaking()
          expect((await confirm(started.attempt_id, as)).status).toBe("refund_pending")
          write.mockRestore()

          // The bank sends the money back to the store.
          Object.assign(razorpay.refundsOf(order_id)[0]!, { status: "failed" })
          paid.status = "captured"
          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect((await row(started.attempt_id)).status).toBe("refund_failed")
          expect(await labels(started.attempt_id)).toEqual(["settle_failed", "refund_failed"])

          expect((await runRefundAttempt(container, started.attempt_id)).status).toBe(
            "refund_pending"
          )
          const standing = razorpay.refundsOf(order_id).filter(({ status }) => status !== "failed")
          expect(standing).toHaveLength(1)
        })
      })

      describe("money on an attempt whose time is over", () => {
        it("goes back when nobody came for it in all its 72 hours, whether it was settling or not", async () => {
          for (const status of ["active", "settling"] as const) {
            const { cartId, started, email } = await pressedPay()
            const { order_id } = started.razorpay
            razorpay.pay({ order_id })
            await checkout.updatePaymentAttempts({ id: started.attempt_id, status })

            advance(AFTER_THE_WINDOW)
            expect(await visit(started.attempt_id)).toEqual([
              { attempt_id: started.attempt_id, action: "close" },
            ])
            expect((await row(started.attempt_id)).status).toBe("refund_pending")
            expect(await ordersOf(cartId)).toEqual([])
            expect(givenBack(order_id)).toHaveLength(1)
            await eventsHaveRun()
            expect((await refundEmails(email))[0]!.text).toContain("We couldn't make your order")
            offset = 0
          }
        })

        // Seen by a trial on the real Razorpay: each visit of a late payment takes the pieces again and
        // moves the deadline ten minutes ahead, which moved the end of the 72 hours with it.
        it("goes back once its 72 hours are over, though every visit failed to make its order", async () => {
          const { cartId, as, started } = await pressedPay()
          const { order_id } = started.razorpay
          razorpay.pay({ order_id })
          const fail = jest
            .spyOn(container.resolve(Modules.ORDER), "createOrders")
            .mockRejectedValue(new Error("Connection terminated unexpectedly"))
          try {
            expect((await confirm(started.attempt_id, as)).status).toBe("settling")
            for (const hours of [1, 24, 24, 23]) {
              advance(hours * HOUR)
              await visit(started.attempt_id)
              expect(await row(started.attempt_id)).toMatchObject({
                status: "settling",
                late: true,
              })
            }
            const { expires_at } = await row(started.attempt_id)
            // Two minutes past the deadline it was made with, and the moment in which the database wrote it.
            const furthest = new Date(started.expires_at).getTime() + 2 * MINUTE + 10_000
            expect(new Date(expires_at).getTime()).toBeLessThanOrEqual(furthest)
            expect(givenBack(order_id)).toEqual([])

            advance(HOUR)
            expect(await visit(started.attempt_id)).toEqual([
              { attempt_id: started.attempt_id, action: "close" },
            ])
          } finally {
            fail.mockRestore()
          }
          expect(await row(started.attempt_id)).toMatchObject({
            ...{ status: "refund_pending", last_error: "order_not_made" },
          })
          expect(await ordersOf(cartId)).toEqual([])
          expect(givenBack(order_id)).toHaveLength(1)
        })

        it("ends an attempt that nobody paid at its last look, and one that Razorpay can't be asked about waits", async () => {
          const { started } = await pressedPay()
          const { order_id } = started.razorpay
          razorpay.outage(order_id, "down")
          advance(AFTER_THE_WINDOW)
          await visit(started.attempt_id)
          expect((await row(started.attempt_id)).status).toBe("active")

          razorpay.outage(order_id, "up")
          advance(HOUR)
          await visit(started.attempt_id)
          expect(await row(started.attempt_id)).toMatchObject({
            ...{ status: "expired", end_reason: "abandoned" },
          })
          advance(HOUR)
          expect(await visit(started.attempt_id)).toEqual([])
          expect(await labels(started.attempt_id)).toEqual([])
        })

        it.each([
          ["Razorpay's event", true],
          ["the last look", false],
        ])(
          "goes back when the bank answered after the attempt was given up: at %s",
          async (_, hears) => {
            const { cartId, started } = await pressedPay()
            const { order_id } = started.razorpay
            advance(11 * MINUTE)
            await visit(started.attempt_id)
            advance(25 * HOUR)
            await visit(started.attempt_id)
            expect(await row(started.attempt_id)).toMatchObject({ end_reason: "abandoned" })

            razorpay.pay({ order_id })
            if (hears) {
              await deliver("order.paid")
              await medusaHears()
              await storeHears()
            } else {
              advance(2 * HOUR)
              expect(await visit(started.attempt_id)).toEqual([])
              advance(48 * HOUR)
              expect(await visit(started.attempt_id)).toEqual([
                { attempt_id: started.attempt_id, action: "look" },
              ])
            }
            expect((await row(started.attempt_id)).status).toBe("refund_pending")
            expect(await ordersOf(cartId)).toEqual([])
            expect(givenBack(order_id)).toHaveLength(1)
          }
        )

        it("is told and never given back when it isn't the attempt's amount: at once, once, and again at the last look", async () => {
          const { as, started } = await pressedPay()
          const { order_id } = started.razorpay
          const paid = razorpay.pay({ order_id, amount: started.amount_paise + 3772 })

          expect((await confirm(started.attempt_id, as)).status).toBe("active")
          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect(await sentry.reported(started.attempt_id)).toEqual([
            { label: "razorpay_unmatched_payment", value: expect.any(String) },
          ])
          expect(errors.mock.calls.map(([line]) => String(line))).toEqual([
            expect.stringContaining(`payments=${paid.id}`),
          ])

          advance(AFTER_THE_WINDOW)
          await visit(started.attempt_id)
          advance(HOUR)
          await visit(started.attempt_id)
          expect(await row(started.attempt_id)).toMatchObject({ end_reason: "abandoned" })
          expect(await labels(started.attempt_id)).toEqual([
            "razorpay_unmatched_payment",
            "razorpay_unmatched_payment",
          ])
          expect(givenBack(order_id)).toEqual([])
        })
      })

      describe("a payment beside the one that made the order", () => {
        it("is told when Razorpay's event made the order, as when the shopper's own confirm did", async () => {
          const { cartId, as, started } = await pressedPay()
          const { order_id } = started.razorpay
          razorpay.pay({ order_id })
          const second = razorpay.pay({ order_id })
          await deliver("order.paid")
          await onlyMedusaHears()
          const [orderId] = await ordersOf(cartId)

          const confirmed = await confirm(started.attempt_id, as)
          expect(confirmed).toMatchObject({ status: "converted", order: { id: orderId } })
          expect(await sentry.reported(started.attempt_id)).toEqual([
            { label: "razorpay_extra_payment", value: expect.any(String) },
          ])
          expect(errors.mock.calls.map(([line]) => String(line))).toEqual([
            expect.stringContaining(`payments=${second.id}`),
          ])
          expect(givenBack(order_id)).toEqual([])
          expect(await moneyOf(orderId!)).toEqual(TAKEN_ONCE)
        })

        it("is told once, however many events and looks see it, and says whether it is the operator's to refund or goes back by itself", async () => {
          for (const [status, says] of [
            ["captured", /refund these in its dashboard/],
            ["authorized", /only holds these.*go back by themselves/],
          ] as const) {
            const { as, started } = await pressedPay()
            const { order_id } = started.razorpay
            const paid = razorpay.pay({ order_id })
            const second = razorpay.pay({ order_id, status })
            await confirm(started.attempt_id, as)
            for (const event of ["order.paid", "payment.captured", "payment.authorized"]) {
              await deliver(event, event === "payment.captured" ? paid : second)
              await storeHears()
            }
            await confirm(started.attempt_id, as)
            expect(await sentry.reported(started.attempt_id)).toEqual([
              { label: "razorpay_extra_payment", value: expect.stringMatching(says) },
            ])
            const third = razorpay.pay({ order_id })
            await deliver("payment.captured", third)
            await storeHears()
            expect(await labels(started.attempt_id)).toHaveLength(2)
            expect(errors.mock.calls.at(-1)).toEqual([
              expect.stringContaining(`payments=${third.id} `),
            ])
          }
        })

        it("that Razorpay only held is told again once Razorpay takes it, since it is the operator's to refund by then", async () => {
          const { as, started } = await pressedPay()
          const { order_id } = started.razorpay
          razorpay.pay({ order_id })
          const second = razorpay.pay({ order_id, status: "authorized" })
          await confirm(started.attempt_id, as)
          second.status = "captured"
          await deliver("payment.captured", second)
          await storeHears()
          expect(await sentry.reported(started.attempt_id)).toEqual([
            { label: "razorpay_extra_payment", value: expect.stringMatching(/only holds these/) },
            { label: "razorpay_extra_payment", value: expect.stringMatching(/refund these in/) },
          ])
        })

        it("is told when the bank answers it after the order was made: at Razorpay's event, or at the last look", async () => {
          for (const hears of [true, false]) {
            const { as, started } = await pressedPay()
            const { order_id } = started.razorpay
            const waiting = razorpay.pay({ order_id, status: "created" })
            razorpay.pay({ order_id })
            expect((await confirm(started.attempt_id, as)).status).toBe("converted")
            expect(await labels(started.attempt_id)).toEqual([])

            waiting.status = "captured"
            if (hears) {
              await deliver("payment.captured", waiting)
              await medusaHears()
              await storeHears()
            } else {
              advance(AFTER_THE_WINDOW)
              expect(await visit(started.attempt_id)).toEqual([
                { attempt_id: started.attempt_id, action: "look" },
              ])
              advance(HOUR)
              expect(await visit(started.attempt_id)).toEqual([])
            }
            expect(await labels(started.attempt_id)).toEqual(["razorpay_extra_payment"])
            expect(givenBack(order_id)).toEqual([])
            offset = 0
          }
        })

        it("is told at the last look when the bank answers it after the first went back, whatever became of that refund", async () => {
          for (const [status, mode] of [
            ["refunded", "processed"],
            ["refund_failed", "failed"],
            // Its own visits would come first, each hour until the bank has it.
            ["refund_pending", null],
          ] as const) {
            const { as, started, cartId } = await pressedPay()
            const { order_id } = started.razorpay
            const waiting = razorpay.pay({ order_id, status: "created" })
            razorpay.pay({ order_id })
            if (mode) razorpay.refundMode(order_id, mode)
            const line = { variant_id: other.variant_id, quantity: 1 }
            await api.post(`/store/carts/${cartId}/line-items`, line, as)
            expect((await confirm(started.attempt_id, as)).status).toBe("refund_pending")
            advance(3 * MINUTE)
            if (mode) await visit(started.attempt_id)
            expect((await row(started.attempt_id)).status).toBe(status)

            waiting.status = "captured"
            advance(AFTER_THE_WINDOW)
            expect(await visit(started.attempt_id)).toEqual([
              { attempt_id: started.attempt_id, action: "look" },
            ])
            const told = errors.mock.calls.map(([said]) => String(said))
            expect(told.filter((said) => said.startsWith("razorpay_extra_payment "))).toEqual([
              expect.stringMatching(new RegExp(`payments=${waiting.id} .*refund these in`)),
            ])
            expect((await row(started.attempt_id)).status).toBe(status)
            expect(givenBack(order_id)).toHaveLength(1)
            errors.mockClear()
            offset = 0
          }
        })
      })

      // A database brought back from last night's dump lacks today's attempts, and Razorpay has their
      // money (ADR 0190). A window that was open before the restore can still take one after it.
      describe("a payment that no attempt names", () => {
        const told = (orderId: string) => sentry.reported(orderId, "razorpay_order_id")

        it("is told to the operator with its Razorpay order at Razorpay's word, and never given back by the store", async () => {
          for (const [status, event] of [
            ["captured", "payment.captured"],
            ["authorized", "payment.authorized"],
          ] as const) {
            const { cartId, as, started } = await pressedPay()
            const { order_id } = started.razorpay
            await checkout.deletePaymentAttempts([started.attempt_id])
            const { id } = razorpay.pay({ order_id, status })
            await expect(confirm(started.attempt_id, as)).rejects.toThrow("answered 404")

            errors.mockClear()
            // Razorpay's events of one payment come twice or three times.
            expect(await deliver(event)).toBe(200)
            await storeHears()
            expect(await deliver(event)).toBe(200)
            await storeHears()
            expect(await told(order_id)).toEqual([
              {
                label: "razorpay_unknown_payment",
                value: expect.stringMatching(/^Razorpay holds a payment that no payment attempt/),
              },
            ])
            expect(errors.mock.calls.map(([line]) => String(line))).toEqual([
              expect.stringContaining(`payments=${id} started_as=${started.attempt_id}`),
            ])
            expect(givenBack(order_id)).toEqual([])
            expect(capturesAsked()).toBe(0)
            expect(await ordersOf(cartId)).toEqual([])
          }
        })

        it("isn't told once it has gone back, and is asked about again while Razorpay can't say", async () => {
          const { started } = await pressedPay()
          const { order_id } = started.razorpay
          // The stand-in numbers its orders anew for each case.
          const before = await told(order_id)
          await checkout.deletePaymentAttempts([started.attempt_id])
          const { id, amount } = razorpay.pay({ order_id })
          razorpay.outage(order_id, "down")
          await deliver("order.paid")
          await storeHears()
          expect(await told(order_id)).toEqual(before)
          expect(errors.mock.calls.map(([line]) => String(line))).toEqual([
            expect.stringMatching(new RegExp(`^reconcile_failed razorpay_order_id=${order_id} `)),
          ])

          razorpay.outage(order_id, "up")
          razorpay.made(id, amount)
          await tryAgainNow(container, CHECKOUT_EVENTS.razorpay_paid, {
            razorpay_order_id: order_id,
          })
          await eventsHaveRun()
          expect(await told(order_id)).toEqual(before)
        })
      })

      it("is no payment, and nothing to tell or to try again, when Razorpay knows no such order", async () => {
        await expect(settlePaidOrder(container, "order_Nobodys")).resolves.toBeUndefined()
        expect(await sentry.reported("order_Nobodys", "razorpay_order_id")).toEqual([])
        expect(errors).not.toHaveBeenCalled()
      })

      // The store's rows are of an earlier moment than Razorpay's money, as after a dump was brought
      // back: what Razorpay did since is there, and the store has no word of it (ADR 0190).
      describe("a store whose rows are of an earlier moment", () => {
        const at = Math.floor(Date.now() / 1000)
        /** An order paid online this many seconds before now, and its payment. */
        const paidAgo = async (seconds: number) => {
          const { as, started } = await pressedPay()
          const { order_id } = started.razorpay
          const payment = razorpay.pay({ order_id, created_at: at - seconds })
          const { order } = await confirm(started.attempt_id, as)
          return { id: order!.id, payment }
        }
        /** The moment that the rows are of: two hours ago. */
        const MOMENT = 2 * 3_600
        /** What the comparison says of each payment: the kind, and in rupees a refund that is lacking. */
        const compared = async () => {
          const { differences } = await runCompareRazorpay(
            container,
            new Date((at - MOMENT) * 1000)
          )
          return differences.map(({ kind, held, refund }) => [
            held.payment_id,
            kind,
            ...(refund ? [refund.amount / 100] : []),
          ])
        }

        it("has the operator read each payment and refund that it lacks, by its order, and asks Razorpay for no more than its lists", async () => {
          const [, whole, part, old] = [
            await paidAgo(0),
            await paidAgo(0),
            await paidAgo(0),
            await paidAgo(2 * MOMENT),
          ]
          razorpay.made(whole.payment.id, 159_800)
          razorpay.made(part.payment.id, 20_000)
          razorpay.made(part.payment.id, 30_000)
          razorpay.made(old.payment.id, 50_000)
          const again = await paidAgo(3_600)
          // Its shopper was at the bank at the moment: Razorpay dates a payment by its beginning.
          const underWay = await paidAgo(MOMENT + 10 * 60)
          const open = await pressedPay()
          const waits = razorpay.pay({ order_id: open.started.razorpay.order_id, created_at: at })
          const lost = await pressedPay()
          const unknown = razorpay.pay({ order_id: lost.started.razorpay.order_id, created_at: at })
          await checkout.deletePaymentAttempts([lost.started.attempt_id])

          razorpay.asked.length = 0
          const found = await compared()
          expect(found).toHaveLength(9)
          expect(found).toEqual(
            expect.arrayContaining([
              [whole.payment.id, "gone_back", 1598],
              [part.payment.id, "refund", 200],
              [part.payment.id, "refund", 300],
              [old.payment.id, "refund", 500],
              [old.payment.id, "made_again"],
              [again.payment.id, "made_again"],
              [underWay.payment.id, "made_again"],
              [waits.id, "waits"],
              [unknown.id, "unknown"],
            ])
          )
          const reads = [whole, part, old].map(
            ({ payment }) => `GET /payments/${payment.id}/refunds`
          )
          expect(razorpay.asked.map(({ call }) => call.replace(/\?.*/, "")).sort()).toEqual(
            ["GET /payments", "GET /refunds", `GET /payments/${old.payment.id}`, ...reads].sort()
          )

          // What the guide has the operator do with the two: no money goes, and the store then knows. One
          // press for one of a payment's refunds has all of them written down.
          const operator = operatorOf({ api, container, admin: admin.headers })
          const refunds = [whole, part].map(({ payment }) => payment.order_id!).map(givenBack)
          expect((await operator.press(`/admin/orders/${whole.id}/cancel`)).status).toBe(200)
          expect((await operator.refund(part.id, 300)).status).toBe(200)
          expect([whole, part].map(({ payment }) => payment.order_id!).map(givenBack)).toEqual(
            refunds
          )
          const left = (await compared()).map(([payment]) => payment)
          expect(left).not.toContain(whole.payment.id)
          expect(left).not.toContain(part.payment.id)
        })

        it("takes one press for the refunds that it lacks of a payment, for one of them or for their sum, and sends nothing for a second press for the one", async () => {
          const operator = operatorOf({ api, container, admin: admin.headers })
          const [one, sum] = [await paidAgo(0), await paidAgo(0)]
          for (const { payment } of [one, sum]) {
            for (const amount of [20_000, 30_000]) razorpay.made(payment.id, amount)
          }
          expect((await operator.refund(sum.id, 500)).status).toBe(200)
          expect((await operator.refund(one.id, 300)).status).toBe(200)
          expect(await operator.refund(one.id, 300)).toMatchObject({
            status: 400,
            data: { message: expect.stringMatching(/^Nothing was sent now\. .*₹200/) },
          })
          for (const { id, payment } of [one, sum]) {
            expect(givenBack(payment.order_id!)).toHaveLength(2)
            expect((await operator.moneyOf(id)).recorded.slice(1).sort()).toEqual([
              ...["refund -200", "refund -300"],
            ])
          }
          const left = (await compared()).map(([payment]) => payment)
          expect(left).not.toContain(one.payment.id)
          expect(left).not.toContain(sum.payment.id)
        })
      })

      it("makes the order when its deadline passes between the store's look at the payment and Medusa's check", async () => {
        const { as, started } = await pressedPay()
        razorpay.pay({ order_id: started.razorpay.order_id })
        advance(new Date(started.expires_at).getTime() - Date.now() - 2_000)
        const write = checkout.updatePaymentAttempts.bind(checkout) as (row: unknown) => unknown
        const slow = jest.spyOn(checkout, "updatePaymentAttempts").mockImplementation((async (row: {
          status?: string
        }) => {
          if (row.status === "settling") advance(4_000)
          return write(row)
        }) as never)

        const confirmed = await confirm(started.attempt_id, as)
        slow.mockRestore()
        expect(confirmed).toMatchObject({ status: "converted", late: false })
        expect(givenBack(started.razorpay.order_id)).toEqual([])
      })

      // ADR 0117: the GST inside the prices, which Medusa leaves wrong on a bag in two ways.
      describe("the tax of a bag that is paid for", () => {
        /** The tax lines of an order's pieces and its delivery, and the GST inside its total. */
        async function taxOf(orderId: string) {
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: [
              "total",
              "tax_total",
              "items.tax_lines.*",
              "shipping_methods.tax_lines.code",
              "shipping_methods.tax_lines.rate",
            ],
            filters: { id: orderId },
          })
          type Line = { code: string; rate: number } | null
          const order = data[0] as unknown as {
            total: number
            tax_total: number
            items: { tax_lines: Line[] }[]
            shipping_methods: { tax_lines: Line[] }[]
          }
          const lines = (some: { tax_lines: Line[] }[]) =>
            some.flatMap(({ tax_lines }) => tax_lines.map((one) => `${one!.code} ${one!.rate}`))
          return {
            total: Number(order.total),
            tax: Math.round(Number(order.tax_total) * 100) / 100,
            lines: [...lines(order.items), ...lines(order.shipping_methods)].sort(),
          }
        }

        it("is worked out again at Place order, after a piece's price crossed ₹2,625 and its number changed", async () => {
          const pressed = await pressedPay(sari)
          const { cartId, as } = pressed
          await api.post(
            `/admin/products/${sari.product_id}/variants/${sari.variant_id}`,
            { prices: [{ currency_code: "inr", amount: 2799 }] },
            admin
          )
          const { data: read } = await api.get(`/store/carts/${cartId}?fields=items.id`, as)
          await api.post(
            `/store/carts/${cartId}/line-items/${read.cart.items[0].id}`,
            { quantity: 2 },
            as
          )

          const again = await pressAgain(pressed)
          razorpay.pay({ order_id: again.razorpay!.order_id })
          const made = await confirm(again.attempt_id, as)
          expect(made.status).toBe("converted")
          expect(again.amount_paise).toBe(559800)
          expect(await taxOf(made.order!.id)).toEqual({
            ...{ total: 5598, tax: 853.93 },
            lines: ["CGST 9", "CGST 9", "SGST 9", "SGST 9"],
          })
        })

        it("has CGST and SGST after the same piece was added again and taken out, online and in cash", async () => {
          for (const provider of ["razorpay", "cod"] as const) {
            const pressed = await pressedPay()
            const { cartId, as } = pressed
            const { data: read } = await api.get(`/store/carts/${cartId}?fields=items.id`, as)
            const line: string = read.cart.items[0].id
            // Medusa writes both new lines on the first row it reads, which goes by the rows' ids: a
            // coin toss, unless CGST's comes first.
            await dbConnection.raw(
              `update cart_line_item_tax_line set id = (case code when 'CGST' then 'a' else 'b' end) || id
                where item_id = ?`,
              [line]
            )
            const more = { variant_id: piece.variant_id, quantity: 1 }
            await api.post(`/store/carts/${cartId}/line-items`, more, as)
            await api.post(`/store/carts/${cartId}/line-items/${line}`, { quantity: 1 }, as)

            const again = await pressAgain(pressed, provider)
            if (again.razorpay) razorpay.pay({ order_id: again.razorpay.order_id })
            const made = again.order ?? (await confirm(again.attempt_id, as)).order
            expect(await taxOf(made!.id)).toEqual({
              ...{ total: 1598, tax: 76.1 },
              lines: ["CGST 2.5", "CGST 2.5", "SGST 2.5", "SGST 2.5"],
            })
          }
        })

        it("starts nothing while it can't be worked out, and holds no piece", async () => {
          const pressed = await pressedPay()
          await changedAndPutBack(pressed)
          const rows = async () =>
            (await checkout.listPaymentAttempts({ cart_id: pressed.cartId })).map(
              ({ id, status, end_reason }) => ({ id, status, end_reason })
            )
          const before = await rows()
          const asked = razorpay.asked.length
          const classOf = (gst_rate_class: string | null) =>
            dbConnection.raw(
              `update product_details set gst_rate_class = ? where id in
                (select product_details_id from product_product_catalog_product_details
                  where product_id = ?)`,
              [gst_rate_class, piece.product_id]
            )
          await classOf(null)
          try {
            expect((await press(pressed)).status).toBe(500)
          } finally {
            await classOf("apparel_threshold")
          }
          expect(await rows()).toEqual(before)
          expect(razorpay.asked).toHaveLength(asked)
          expect((await press(pressed)).status).toBe(200)
        })
      })

      // A shopper who paid online and then chose cash for the same bag (ADR 0205). Razorpay hears of the
      // money after Place order was pressed, or the press would have opened the online order (ADR 0196).
      describe("a payment that a cash order took the place of", () => {
        it.each([
          ["the shopper's own confirm", "confirm"],
          ["Razorpay's word", "event"],
          ["the job's visit", "visit"],
        ] as const)(
          "goes back in words of its own, in the email and in the answer that the page reads, and never as a bag that changed: at %s",
          async (_, heard) => {
            const pressed = await pressedPay()
            const { cartId, as, started, email } = pressed
            const { attempt_id } = started
            const { order_id } = started.razorpay
            const placed = await pressAgain(pressed, "cod")
            razorpay.pay({ order_id })

            if (heard === "confirm") await confirm(attempt_id, as)
            if (heard === "event") {
              await deliver("order.paid")
              await medusaHears()
              await storeHears()
            }
            advance(3 * MINUTE)
            await visit(attempt_id)
            const { data } = await api.get(`/store/payment-attempts/${attempt_id}`, as)
            expect(PaymentAttemptResponse.parse(data)).toMatchObject({
              ...{ status: heard === "visit" ? "refund_pending" : "refunded", order: null },
              refund_reason: "paid_in_cash_instead",
            })
            expect(givenBack(order_id)).toEqual([{ amount: 159800, receipt: `late_${attempt_id}` }])
            expect(await ordersOf(cartId)).toEqual([placed.order!.id])

            await eventsHaveRun()
            const [told, ...more] = await refundEmails(email)
            expect(more).toEqual([])
            expect(told!.subject).toBe("We're refunding your online payment")
            const words =
              "You chose cash on delivery after paying online, so we're refunding your ₹1,598 online payment."
            expect(told!.text).toContain(words)
            expect(told!.text).not.toMatch(/\bbag\b/i)
            expect(await sentry.reported(attempt_id)).toEqual([])
          }
        )

        it("says so too when the order was cancelled since and the operator gave the payment back in Razorpay's dashboard", async () => {
          const pressed = await pressedPay()
          const { as, started, email } = pressed
          const { order_id } = started.razorpay
          const placed = await pressAgain(pressed, "cod")
          await api.post(`/admin/orders/${placed.order!.id}/cancel`, {}, admin)
          razorpay.made(razorpay.pay({ order_id }).id, 159800)

          expect(await confirm(started.attempt_id, as)).toMatchObject({
            ...{ status: "refund_pending", refund_reason: "paid_in_cash_instead" },
          })
          expect(givenBack(order_id)).toHaveLength(1)
          await eventsHaveRun()
          const subjects = (await refundEmails(email)).map(({ subject }) => subject)
          expect(subjects).toEqual(["We're refunding your online payment"])
        })

        // Place order holds the pieces first and makes the order a moment later.
        it("waits while the cash order is being placed, since nobody can say yet why it would go back", async () => {
          const pressed = await pressedPay()
          const { cartId, as, started } = pressed
          const { attempt_id } = started
          const { order_id } = started.razorpay
          const { result: placing } = await startPaymentAttemptWorkflow(container).run({
            input: { cart_id: cartId, provider: "cod", total_paise: 159800 },
          })
          razorpay.pay({ order_id })

          const asked = await confirm(attempt_id, as)
          expect(asked).toMatchObject({ status: "expired", unread: true })
          expect(givenBack(order_id)).toEqual([])

          await settlePaymentAttemptWorkflow(container).run({
            input: { attempt_id: placing.attempt.id, place_cod_order: true },
          })
          expect(await ordersOf(cartId)).toHaveLength(1)
          expect(await confirm(attempt_id, as)).toMatchObject({
            ...{ status: "refund_pending", refund_reason: "paid_in_cash_instead" },
          })
          expect(givenBack(order_id)).toHaveLength(1)
        })

        // A backend that died between the two halves of Place order. The job comes to a payment of more than
        // half an hour ago once an hour, and gives the cash press up a run or two later.
        it("waits no longer than that cash order does when its press died halfway, though the job comes to an older payment once an hour", async () => {
          const pressed = await pressedPay()
          const { cartId, started } = pressed
          const { attempt_id } = started
          const { order_id } = started.razorpay
          advance(40 * MINUTE)
          const { result: died } = await startPaymentAttemptWorkflow(container).run({
            input: { cart_id: cartId, provider: "cod", total_paise: 159800 },
          })
          razorpay.pay({ order_id })

          advance(MINUTE)
          await reconcilePaymentAttempts(container)
          expect(givenBack(order_id)).toEqual([])
          for (let run = 0; run < 2; run += 1) {
            advance(2 * MINUTE)
            await reconcilePaymentAttempts(container)
          }
          expect(await row(died.attempt.id)).toMatchObject({ end_reason: "abandoned" })
          expect(await ordersOf(cartId)).toEqual([])
          expect(await row(attempt_id)).toMatchObject({
            ...{ status: "refund_pending", last_error: "attempt_superseded" },
          })
          expect(givenBack(order_id)).toEqual([{ amount: 159800, receipt: `late_${attempt_id}` }])
        })

        it("keeps the words of a changed bag when the cash order wasn't made", async () => {
          const pressed = await pressedPay()
          const { cartId, as, started, email } = pressed
          const fail = jest
            .spyOn(container.resolve(Modules.ORDER), "createOrders")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          expect((await press(pressed, "cod")).status).toBe(500)
          fail.mockRestore()
          razorpay.pay({ order_id: started.razorpay.order_id })

          expect(await confirm(started.attempt_id, as)).toMatchObject({
            ...{ status: "refund_pending", order: null, refund_reason: "bag_changed" },
          })
          expect(await ordersOf(cartId)).toEqual([])
          await eventsHaveRun()
          const [told, ...more] = await refundEmails(email)
          expect(more).toEqual([])
          expect(told!.subject).toBe("We've started your ₹1,598 refund")
          expect(told!.text).toContain("Your bag changed while you paid")
          expect(told!.text).not.toMatch(/cash on delivery/i)
        })

        it("keeps them too when another payment online made the bag's order", async () => {
          const pressed = await pressedPay()
          const { cartId, as, started } = pressed
          await changedAndPutBack(pressed)
          const again = await pressAgain(pressed)
          razorpay.pay({ order_id: again.razorpay!.order_id })
          const { order } = await confirm(again.attempt_id, as)
          expect(await ordersOf(cartId)).toEqual([order!.id])

          razorpay.pay({ order_id: started.razorpay.order_id })
          expect(await confirm(started.attempt_id, as)).toMatchObject({
            ...{ status: "refund_pending", refund_reason: "bag_changed" },
          })
        })
      })
    })
  },
})
