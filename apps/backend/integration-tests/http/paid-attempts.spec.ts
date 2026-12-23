import {
  CLIENT_IP_HEADER,
  PaymentAttemptResponse,
  TURNSTILE_TOKEN_HEADER,
  toPaise,
  type PaymentAttemptDTO,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, PaymentWebhookEvents } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import { CHECKOUT_EVENTS } from "../../src/modules/checkout/attempt"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { setupStore } from "../../src/scripts/setup-store"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun, runLaterNow } from "../helpers/events"
import { orderPlacer, recordedCaptures, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { sentWith } from "../helpers/ses"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// What becomes of the money of a payment attempt, however its payment and its bag met (ADR 0169):
// the booted backend, a bag and an account of its own for each case, and Razorpay's stand-in in the
// process, whose books say what the store holds. Each case ends with an order that the money stands
// for, or with the money given back once, or with the operator told. The job that finishes late
// payments is run by the case, on a clock that it moves forward.

const KOLKATA = "700029"
const MINUTE = 60_000

const razorpay = standInRazorpay()
standInShiprocket()

type Caller = Readonly<{ headers: Record<string, string> }>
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
      /** The store's own answer to the deliveries that wait in Redis, now. */
      const storeHears = () => runLaterNow(container, CHECKOUT_EVENTS.razorpay_paid)
      const medusaHears = () => runLaterNow(container, PaymentWebhookEvents.WebhookReceived)

      const labels = async (attemptId: string) =>
        (await sentry.reported(attemptId)).map(({ label }) => label)

      beforeAll(async () => {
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

      // An order's emails still on their way would meet the next case's database.
      afterEach(() => eventsHaveRun())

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
              ...{ code: "PUJO", type: "standard", status: "active", is_tax_inclusive: true },
              application_method: {
                ...{ type: "percentage", target_type: "items", allocation: "across", value: 10 },
                currency_code: "inr",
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
          razorpay.captureFault(lost.order_id, "lost")
          const confirmed = await confirm(lost.started.attempt_id, lost.as)
          expect(confirmed.status).toBe("converted")
          expect(capturesAsked()).toBe(1)
          expect(await moneyOf(confirmed.order!.id)).toEqual(TAKEN_ONCE)

          const unheard = await authorized()
          razorpay.captureFault(unheard.order_id, "unheard")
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

      describe("a payment beside the one that made the order", () => {
        it("is told when Razorpay's event made the order, as when the shopper's own confirm did", async () => {
          const { cartId, as, started } = await pressedPay()
          const { order_id } = started.razorpay
          razorpay.pay({ order_id })
          const second = razorpay.pay({ order_id })
          await deliver("order.paid")
          await medusaHears()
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
    })
  },
})
