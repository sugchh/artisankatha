import { setTimeout as sleep } from "node:timers/promises"

import {
  BagOrderResponse,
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
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import { CHECKOUT_EVENTS } from "../../src/modules/checkout/attempt"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { setupStore } from "../../src/scripts/setup-store"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun, forgetLater, runLaterNow } from "../helpers/events"
import { orderPlacer, recordedCaptures, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { sentWith } from "../helpers/ses"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// What the next press of Pay or Place order does for a bag that is paid for already, or may be (ADR
// 0196): the booted backend, a bag and an account of its own for each case, and Razorpay's stand-in in
// the process, whose books say what the store holds. In each case the shopper paid, or didn't, and
// nobody told the store: no confirm, and no event of Razorpay's.

const KOLKATA = "700029"
const MINUTE = 60_000

const razorpay = standInRazorpay()
standInShiprocket()

type Caller = Readonly<{ headers: Record<string, string> }>
type Pressed = Awaited<ReturnType<OrderPlacer["pressedPay"]>> & Readonly<{ email: string }>

medusaIntegrationTestRunner({
  moduleName: "paid-unheard",
  testSuite: ({ api, getContainer }) => {
    describe("a press on a bag that Pay was pressed for", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let storefront: Record<string, string>
      let admin: Caller
      let placer: OrderPlacer
      let piece: CreatedPiece
      let other: CreatedPiece
      let sari: CreatedPiece
      let restoreClock: () => void = () => {}
      let offset = 0
      let sentry: ReturnType<typeof recordSentry>

      const advance = (ms: number) => {
        offset += ms
      }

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
      /** The attempt that a press answers with. */
      async function pressAgain(
        pressed: Pressed,
        provider?: PaymentProvider
      ): Promise<PaymentAttemptDTO> {
        const { status, data } = await press(pressed, provider)
        if (status !== 200) throw new Error(`The press answered ${status}: ${data?.message}`)
        return PaymentAttemptResponse.parse(data)
      }

      /**
       * The storefront's ask as /checkout opens: the bag's total, and the attempt whose payment is there,
       * which says whether its shopper has to pay at all.
       */
      async function opened({ cartId, as }: Pick<Pressed, "cartId" | "as">, page = "checkout") {
        const query = page === "checkout" ? "fields=total&payment=true" : "fields=total"
        const { data } = await api.post(`/store/carts/${cartId}/today?${query}`, {}, as)
        const { cart, paid_attempt } = data
        return {
          total: cart.total as number,
          paid: paid_attempt && PaymentAttemptResponse.parse(paid_attempt),
        }
      }

      /** What a page that was drawn from the bag hears of its order (ADR 0203). */
      async function bagOrder({ cartId, as }: Pick<Pressed, "cartId" | "as">) {
        const asked = { ...as, validateStatus: () => true }
        // While something has the bag it answers 409, and the storefront's press asks again.
        for (let tries = 1; ; tries += 1) {
          const { status, data } = await api.get(`/store/carts/${cartId}/order`, asked)
          if (status === 409 && tries < 8) continue
          if (status !== 200) throw new Error(`The bag's order answered ${status}`)
          return BagOrderResponse.parse(data)
        }
      }

      /** The attempt as the confirm answers it to the storefront, which has nothing that Razorpay signed. */
      async function confirmed({ started, as }: Pick<Pressed, "started" | "as">) {
        const from = { [CLIENT_IP_HEADER]: clientIp() }
        const headers = { ...as.headers, ...from }
        const { attempt_id } = started
        const url = `/store/payment-attempts/${attempt_id}/confirm`
        return PaymentAttemptResponse.parse((await api.post(url, {}, { headers })).data)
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

      /** The attempts of a cart, whatever became of each. */
      const attemptsOf = async ({ cartId }: Pick<Pressed, "cartId">) =>
        (await checkout.listPaymentAttempts({ cart_id: cartId })).map(({ id }) => id)

      /** What Razorpay gave back of an order's payments: each refund's amount and receipt. */
      const givenBack = (orderId: string) =>
        razorpay.refundsOf(orderId).map(({ amount, receipt }) => ({ amount, receipt }))

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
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
        const stocked = { stocked: 50 }
        piece = await createPiece(container, fixture, {
          ...{ handle: "unheard-stole", title: "Kantha Stole", sku: "KANTHA-STO-001", price: 1499 },
          ...stocked,
        })
        other = await createPiece(container, fixture, {
          ...{ handle: "unheard-cover", title: "Kantha Cover", sku: "KANTHA-CUS-001", price: 499 },
          ...stocked,
        })
        sari = await createPiece(container, fixture, {
          ...{ handle: "unheard-sari", title: "Kantha Sari", sku: "KANTHA-SAR-001", price: 2499 },
          ...stocked,
        })
      })

      beforeEach(() => {
        offset = 0
        razorpay.reset()
      })

      // As in paid-attempts.spec.ts: the stand-in numbers its orders anew for each case.
      afterEach(async () => {
        await forgetLater(container, CHECKOUT_EVENTS.razorpay_paid)
        await forgetLater(container, PaymentWebhookEvents.WebhookReceived)
        await eventsHaveRun()
      })

      afterAll(async () => {
        restoreClock()
        await sentry.close()
      })

      // Its browser closed at the bank, and Razorpay's event is on its way or lost (ADR 0196).
      describe("a payment that the store hasn't heard of", () => {
        /** Pay pressed, and then paid at Razorpay, with no word of it to the store. */
        async function paidUnheard(of = piece) {
          const pressed = await pressedPay(of)
          const { order_id } = pressed.started.razorpay
          razorpay.pay({ order_id })
          return { ...pressed, order_id }
        }
        const ordersAsked = () =>
          razorpay.asked.filter(({ call }) => call === "POST /orders").length
        /** What a press answers while the operator has ordering paused. */
        async function whilePaused(presses: () => Promise<void>): Promise<void> {
          await api.post("/admin/ordering", { ordering_paused: true, paused_until: null }, admin)
          try {
            await presses()
          } finally {
            await api.post("/admin/ordering", { ordering_paused: false }, admin)
          }
        }
        /** The press opened the order of the payment that is there, and nothing else was started. */
        async function expectOpened(pressed: Pressed, again: PaymentAttemptDTO): Promise<void> {
          const { attempt_id } = pressed.started
          expect(again).toMatchObject({
            ...{ attempt_id, provider: "razorpay", status: "converted", razorpay: null },
          })
          expect(await ordersOf(pressed.cartId)).toEqual([again.order!.id])
          expect(await attemptsOf(pressed)).toEqual([attempt_id])
          expect(ordersAsked()).toBe(1)
          expect(await recordedCaptures(container, again.order!.id)).toEqual([pressed.total])
        }

        it("opens its order at the next press of Pay, which starts no other payment", async () => {
          const pressed = await paidUnheard()
          await expectOpened(pressed, await pressAgain(pressed))
        })

        it("opens it at Place order too: no cash order is placed beside it", async () => {
          const pressed = await paidUnheard()
          await expectOpened(pressed, await pressAgain(pressed, "cod"))
        })

        it("opens it once the hold is over, at the price that was paid, though the piece is dearer by then", async () => {
          const pressed = await paidUnheard(sari)
          await api.post(
            `/admin/products/${sari.product_id}/variants/${sari.variant_id}`,
            { prices: [{ currency_code: "inr", amount: 2599 }] },
            admin
          )
          advance(11 * MINUTE)
          const again = await pressAgain(pressed)
          await expectOpened(pressed, again)
          expect(again).toMatchObject({ late: true, amount_paise: 249_900 })
        })

        it("opens it while ordering is paused", async () => {
          const pressed = await paidUnheard()
          await whilePaused(async () => expectOpened(pressed, await pressAgain(pressed)))
        })

        it("opens the order that Razorpay's event made of it, while ordering is paused too", async () => {
          const pressed = await paidUnheard()
          // Medusa's own answer to the event makes the order, and the store's is lost.
          const { body, headers } = razorpay.deliver("order.paid")
          await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
          await forgetLater(container, CHECKOUT_EVENTS.razorpay_paid)
          await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
          expect(await ordersOf(pressed.cartId)).toHaveLength(1)
          await whilePaused(async () => {
            for (const provider of ["razorpay", "cod"] as const) {
              await expectOpened(pressed, await pressAgain(pressed, provider))
            }
          })
        })

        it("is said to be paid, with no window to open, while its order can't be made yet: at Pay and at Place order", async () => {
          const pressed = await pressedPay()
          const { order_id } = pressed.started.razorpay
          razorpay.pay({ order_id, status: "authorized" })
          const { attempt_id } = pressed.started
          for (const provider of ["razorpay", "cod"] as const) {
            razorpay.captureFault(order_id, "refused")
            expect(await pressAgain(pressed, provider)).toMatchObject({
              ...{ attempt_id, status: "settling", paid: true, razorpay: null, order: null },
            })
          }
          // The store knows of the payment by now, so Razorpay needn't be there to say it again.
          razorpay.outage(order_id, "down")
          for (const provider of ["razorpay", "cod"] as const) {
            expect(await pressAgain(pressed, provider)).toMatchObject({ attempt_id, paid: true })
          }
          expect(await ordersOf(pressed.cartId)).toEqual([])
          expect(await attemptsOf(pressed)).toEqual([attempt_id])

          razorpay.outage(order_id, "up")
          await expectOpened(pressed, await pressAgain(pressed))
        })

        it("is said to be paid when Razorpay goes away, or the store fails, as its order is made", async () => {
          const pressed = await paidUnheard()
          const { attempt_id } = pressed.started
          razorpay.outage(pressed.order_id, "down", 1)
          expect(await pressAgain(pressed)).toMatchObject({
            ...{ attempt_id, paid: true, razorpay: null, order: null },
          })
          razorpay.outage(pressed.order_id, "up")
          expect(await sentry.reported(attempt_id)).toEqual([])

          const write = jest
            .spyOn(checkout, "updatePaymentAttempts")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          expect(await pressAgain(pressed, "cod")).toMatchObject({
            ...{ attempt_id, paid: true, razorpay: null, order: null },
          })
          write.mockRestore()
          expect((await sentry.reported(attempt_id)).map(({ label }) => label)).toEqual([
            "settle_failed",
          ])
          await expectOpened(pressed, await pressAgain(pressed))
        })

        it.each([
          ["Pay a new payment", "razorpay"],
          ["Place order a cash order", "cod"],
        ] as const)(
          "goes back when the address changed after it, and the press starts afresh: %s",
          async (_what, provider) => {
            const pressed = await paidUnheard()
            const { cartId, as, order_id, email } = pressed
            const { attempt_id } = pressed.started
            const moved = { city: "Mumbai", province: "in-mh", postal_code: "400001" }
            const shipping_address = checkoutAddress({ phone: shopper().phone, ...moved })
            await api.post(`/store/carts/${cartId}`, { shipping_address }, as)

            const again = await pressAgain(pressed, provider)

            expect(again.attempt_id).not.toBe(attempt_id)
            expect(again.paid).toBeUndefined()
            const whole = { amount: 159_800, receipt: `late_${attempt_id}` }
            expect(givenBack(order_id)).toEqual([whole])
            expect(await ordersOf(cartId)).toEqual(provider === "cod" ? [again.order!.id] : [])
            await eventsHaveRun()
            const [told, ...more] = await sentWith(email, "payment-refunded-unavailable")
            expect(told!.text).toContain("Your bag changed while you paid")
            expect(more).toEqual([])
          }
        )

        it("goes back once when the pieces changed after it, and Pay starts afresh", async () => {
          const pressed = await paidUnheard()
          const { cartId, as, order_id, started } = pressed
          const line = { variant_id: other.variant_id, quantity: 1 }
          await api.post(`/store/carts/${cartId}/line-items`, line, as)

          const again = await pressAgain(pressed)

          expect(again.attempt_id).not.toBe(started.attempt_id)
          expect(again.razorpay!.order_id).not.toBe(order_id)
          advance(3 * MINUTE)
          await reconcilePaymentAttempts(container)
          expect(givenBack(order_id)).toEqual([
            { amount: 159_800, receipt: `late_${started.attempt_id}` },
          ])
          razorpay.pay({ order_id: again.razorpay!.order_id })
          expect((await pressAgain(pressed)).status).toBe("converted")
        })

        it("is said to be there as the checkout opens, which makes no order itself, and the order is there a moment later", async () => {
          const pressed = await paidUnheard()
          const { attempt_id } = pressed.started
          const says = { attempt_id, status: "active", paid: true, razorpay: null, order: null }
          const bus = container.resolve(Modules.EVENT_BUS)
          const lost = jest.spyOn(bus, "emit").mockResolvedValue(undefined)
          expect(await opened(pressed)).toMatchObject({ total: pressed.total, paid: says })
          await eventsHaveRun()
          expect(await ordersOf(pressed.cartId)).toEqual([])
          lost.mockRestore()

          expect(await opened(pressed)).toMatchObject({ total: pressed.total, paid: says })
          await eventsHaveRun()
          expect(await ordersOf(pressed.cartId)).toHaveLength(1)
          await expectOpened(pressed, await pressAgain(pressed))
          // The bag is an order by now, and nothing is said of a payment.
          expect(await opened(pressed)).toEqual({ total: pressed.total, paid: undefined })
        })

        it("isn't looked for as the bag's own page opens, which leaves it a bag", async () => {
          const pressed = await paidUnheard()
          const asked = razorpay.asked.length
          expect(await opened(pressed, "bag")).toEqual({ total: pressed.total, paid: undefined })
          expect(razorpay.asked).toHaveLength(asked)
          await eventsHaveRun()
          expect(await ordersOf(pressed.cartId)).toEqual([])
        })

        it("is said to be there once the hold is over and while ordering is paused, and its bag keeps its price", async () => {
          const pressed = await paidUnheard(sari)
          const price = (amount: number) =>
            api.post(
              `/admin/products/${sari.product_id}/variants/${sari.variant_id}`,
              { prices: [{ currency_code: "inr", amount }] },
              admin
            )
          await price(2699)
          advance(11 * MINUTE)
          await whilePaused(async () => {
            expect(await opened(pressed)).toMatchObject({
              total: pressed.total,
              paid: { paid: true },
            })
            await eventsHaveRun()
            await expectOpened(pressed, await pressAgain(pressed))
          })
          await price(2499)
        })

        it("is said to be there while its order can't be made yet, though Razorpay is away by then", async () => {
          const pressed = await pressedPay()
          const { attempt_id, razorpay: handoff } = pressed.started
          razorpay.pay({ order_id: handoff.order_id, status: "authorized" })
          razorpay.captureFault(handoff.order_id, "refused")
          expect((await pressAgain(pressed)).status).toBe("settling")
          razorpay.outage(handoff.order_id, "down")
          expect(await opened(pressed)).toMatchObject({
            paid: { attempt_id, status: "settling", paid: true, razorpay: null, order: null },
          })
        })

        it("keeps no page waiting while Razorpay is slow, and the next press opens its order", async () => {
          const pressed = await paidUnheard()
          razorpay.slow(pressed.order_id, 3_000)
          const since = Date.now()
          expect(await opened(pressed)).toEqual({ total: pressed.total, paid: undefined })
          expect(Date.now() - since).toBeLessThan(2_500)
          await expectOpened(pressed, await pressAgain(pressed))
        })

        it("isn't said to be there while Razorpay is away, and the next press opens its order", async () => {
          const pressed = await paidUnheard()
          razorpay.outage(pressed.order_id, "down")
          expect(await opened(pressed)).toEqual({ total: pressed.total, paid: undefined })
          razorpay.outage(pressed.order_id, "up")
          await expectOpened(pressed, await pressAgain(pressed))
        })
      })

      // Another tab opened the bag's order, or its browser holds a newer bag, and a page of the bag still
      // stands open (ADR 0203). It asks what became of its own bag, and never starts a payment for it.
      describe("a bag that a page asks the order of", () => {
        it("names its order, whoever made it: the shopper's confirm or Razorpay's event", async () => {
          const confirmed = await pressedPay()
          await confirmed.pay()
          const [byConfirm] = await ordersOf(confirmed.cartId)
          expect(await bagOrder(confirmed)).toEqual({ order: { id: byConfirm } })

          const heard = await pressedPay()
          razorpay.pay({ order_id: heard.started.razorpay.order_id })
          const { body, headers } = razorpay.deliver("order.paid")
          await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
          await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
          const [byEvent] = await ordersOf(heard.cartId)
          expect(byEvent).toBeDefined()
          expect(await bagOrder(heard)).toEqual({ order: { id: byEvent } })
        })

        it("names the payment that is there while no order is made of it, and makes none", async () => {
          const pressed = await pressedPay()
          const { attempt_id, razorpay: handoff } = pressed.started
          expect(await bagOrder(pressed)).toEqual({ order: null })
          razorpay.pay({ order_id: handoff.order_id })

          expect(await bagOrder(pressed)).toMatchObject({
            order: null,
            paid_attempt: { attempt_id, paid: true, razorpay: null, order: null },
          })
          await eventsHaveRun()
          expect(await ordersOf(pressed.cartId)).toEqual([])

          // Nobody can say, so nothing is said.
          razorpay.outage(handoff.order_id, "down")
          expect(await bagOrder(pressed)).toEqual({ order: null })
          expect(await attemptsOf(pressed)).toEqual([attempt_id])
        })

        it("names no order while it is being made, since that one can still be undone, but what came of it", async () => {
          const pressed = await pressedPay()
          const { attempt_id, razorpay: handoff } = pressed.started
          const { order_id } = handoff
          razorpay.pay({ order_id })
          // Settle hears of the payment. Medusa saves the order, and asks once more before it keeps it.
          razorpay.slow(order_id, 700)
          razorpay.outage(order_id, "down", 2)
          const making = pressAgain(pressed)
          while ((await ordersOf(pressed.cartId)).length === 0) await sleep(20)

          const heard = await bagOrder(pressed)

          expect((await making).order).toBeNull()
          expect(await ordersOf(pressed.cartId)).toEqual([])
          expect(heard).toMatchObject({ order: null, paid_attempt: { attempt_id, paid: true } })

          razorpay.outage(order_id, "up")
          const { order } = await pressAgain(pressed)
          expect(await bagOrder(pressed)).toEqual({ order: { id: order!.id } })
        })
      })

      describe("a bag that nobody has paid for", () => {
        it("keeps its attempt and its deadline when Pay is pressed again, though a payment failed in it", async () => {
          const pressed = await pressedPay()
          const { razorpay: handoff } = pressed.started
          advance(MINUTE)
          expect(await pressAgain(pressed)).toEqual(pressed.started)
          razorpay.pay({ order_id: handoff.order_id, status: "failed" })
          expect(await pressAgain(pressed)).toEqual(pressed.started)
        })

        it("opens with no word of a payment, and asks Razorpay only about the attempt that it has", async () => {
          const reads = () => razorpay.asked.filter(({ call }) => call.startsWith("GET ")).length
          const { cartId, total, as } = await placer.deliveredBag(
            [{ piece }],
            KOLKATA,
            await accountHolder(api, storefront)
          )
          expect(await opened({ cartId, as })).toEqual({ total, paid: undefined })
          expect(reads()).toBe(0)

          const pressed = await pressedPay()
          const before = reads()
          expect(await opened(pressed)).toEqual({ total: pressed.total, paid: undefined })
          expect(reads()).toBe(before + 1)
          await eventsHaveRun()
          expect(await pressAgain(pressed)).toEqual(pressed.started)
        })

        it("is ordered in cash when Place order is pressed after Pay", async () => {
          const pressed = await pressedPay()
          const placed = await pressAgain(pressed, "cod")
          expect(placed).toMatchObject({ provider: "cod", status: "converted" })
          expect(await ordersOf(pressed.cartId)).toEqual([placed.order!.id])
        })
      })

      describe("while Razorpay can't be asked about a bag's payment", () => {
        it("refuses Place order in words of its own and places nothing, and answers Pay with the attempt it had", async () => {
          const pressed = await pressedPay()
          const { razorpay: handoff, attempt_id } = pressed.started
          razorpay.pay({ order_id: handoff.order_id })
          razorpay.outage(handoff.order_id, "down")

          expect(await press(pressed, "cod")).toMatchObject({
            status: 503,
            data: {
              code: "payment_unchecked",
              message: "We can't check your last payment just now. Try again in a minute.",
            },
          })
          expect(await ordersOf(pressed.cartId)).toEqual([])
          expect(await pressAgain(pressed)).toEqual(pressed.started)
          expect(await attemptsOf(pressed)).toEqual([attempt_id])

          razorpay.outage(handoff.order_id, "up")
          const opened = await pressAgain(pressed, "cod")
          expect(opened).toMatchObject({ attempt_id, status: "converted" })
          expect(await ordersOf(pressed.cartId)).toEqual([opened.order!.id])
        })

        // The checkout asks this way once its payment window is gone (ADR 0203), and says that nothing is
        // ordered only where the store knows it.
        it("says so at a confirm of an attempt with no word of a payment, and names a payment that it knows of all the same", async () => {
          const pressed = await pressedPay()
          const { razorpay: handoff, attempt_id } = pressed.started
          expect(await confirmed(pressed)).toEqual(pressed.started)
          razorpay.outage(handoff.order_id, "down")
          expect(await confirmed(pressed)).toEqual({ ...pressed.started, unread: true })

          razorpay.pay({ order_id: handoff.order_id, status: "authorized" })
          razorpay.outage(handoff.order_id, "up")
          razorpay.captureFault(handoff.order_id, "refused")
          const known = { attempt_id, status: "settling", razorpay: null, order: null }
          expect(await confirmed(pressed)).toMatchObject(known)
          razorpay.outage(handoff.order_id, "down")
          expect(await confirmed(pressed)).toMatchObject(known)
        })
      })
    })
  },
})
