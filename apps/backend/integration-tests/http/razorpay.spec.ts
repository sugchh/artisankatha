import {
  CASH_ON_DELIVERY,
  CLIENT_IP_HEADER,
  PaymentAttemptResponse,
  RAZORPAY,
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
  readCartMeta,
  toPaise,
} from "@artisankatha/shared"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import RazorpayProvider from "../../src/modules/razorpay/service"
import { checkoutAddress } from "../helpers/address"
import { checkoutSteps } from "../helpers/cart"
import { standInRazorpay, type Delivery } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(60 * 1000)

// Every request to Razorpay goes to this stand-in. The keys in setup.js are nobody's. The start of
// a payment asks Shiprocket's stand-in about the delivery PIN code, which chooses its answer.
//
// Paying online starts on the store's own route since the payment hold (ADR 0137): Pay pressed
// holds the bag and makes the session and Razorpay's order, and Medusa makes no order for a cart
// without a live hold. So the cases that pay press Pay on an account's bag, and Medusa's own routes
// finish them, as Razorpay's window and its webhook do. The cases about a browser that goes around
// the store's start use Medusa's own session route, with what such a browser would write.
const razorpay = standInRazorpay()
beforeEach(() => razorpay.reset())
standInShiprocket()

// Made with openssl: printf 'order_Test1|pay_Test1' | openssl dgst -sha256 -hmac 'not-a-real-secret'
const SIGNATURE = "74f9b9a673d10e8c49d1667be8e68af36a04d251654238ce8f3cd9d4e8ba660b"
const WEBHOOK = "/hooks/payment/razorpay_razorpay"
// Medusa's route answers a delivery at once, and its subscriber reads it 5 seconds later.
const WEBHOOK_DELAY_MS = 5_000
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, cartOf, complete } = checkoutSteps({ api, getContainer })

    /** A bag to pay for, moved to an account as the checkout moves it, and that account's caller. */
    async function accountsCart(price?: number) {
      const { cart, key, region, variant } = await cartToPayFor(price)
      const owner = { headers: { ...key.headers, ...(await accountHolder(api, key.headers)) } }
      await api.post(`/store/carts/${cart}/customer`, {}, owner)
      return { cart, key, owner, region, variant }
    }

    /** Pay pressed on the store's own route, with the total the page shows (ADR 0137). */
    async function pressPay(cart: string, owner: { headers: Record<string, string> }) {
      const { data: shown } = await api.get(`/store/carts/${cart}?fields=total`, owner)
      const body = { provider: "razorpay", total_paise: toPaise(Number(shown.cart.total)) }
      const headers = { ...owner.headers, [CLIENT_IP_HEADER]: clientIp() }
      const answer = await api.post(`/store/carts/${cart}/payment-attempts`, body, { headers })
      return PaymentAttemptResponse.parse(answer.data)
    }

    /** The cart's payment session, as Query reads it, and its path on Medusa's own route. */
    async function sessionOf(cart: string) {
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "cart",
        fields: ["payment_collection.id", "payment_collection.payment_sessions.*"],
        filters: { id: cart },
      })
      const collection = data[0]!.payment_collection!
      const [session] = collection.payment_sessions!
      const path = `/store/payment-collections/${collection.id}/payment-sessions/${session!.id}`
      return { session: session!, path }
    }

    /**
     * What the store's start writes in a session's data, as a browser that goes around the start
     * would write it for its bag: an attempt, the bag, and the bag's total in paise.
     */
    async function asIfHeld(cart: string, caller: { headers: Record<string, string> }) {
      const { data: shown } = await api.get(`/store/carts/${cart}?fields=total`, caller)
      return {
        attempt_id: "pa_written_by_the_browser",
        cart_id: cart,
        amount_paise: toPaise(Number(shown.cart.total)),
      }
    }

    /**
     * Opens a payment session on Medusa's own route, as a browser that goes around the store's start
     * would, and answers what it gets.
     */
    async function startToPay(
      cart: string,
      key: { headers: Record<string, string> },
      data?: object,
      provider_id = RAZORPAY
    ) {
      const opened = await api.post("/store/payment-collections", { cart_id: cart }, key)
      const sessions = `/store/payment-collections/${opened.data.payment_collection.id}/payment-sessions`
      // ADR 0135: a cash session needs the security check's token; Razorpay's ignores it.
      const checked = { headers: { ...key.headers, [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN } }
      const answer = await api.post(sessions, { provider_id, data }, checked)
      const [session] = answer.data.payment_collection.payment_sessions
      return { session, path: `${sessions}/${session.id}` }
    }

    describe("the start of a Razorpay payment", () => {
      it("is a way to pay that the region offers beside cash", async () => {
        const { key, region } = await cartToPayFor()

        const { data } = await api.get(`/store/payment-providers?region_id=${region}`, key)

        const ids = data.payment_providers.map((provider: { id: string }) => provider.id)
        expect(ids.sort()).toEqual([CASH_ON_DELIVERY, RAZORPAY].sort())
      })

      it("asks Razorpay for one order of the cart's total, in paise, for the payment attempt", async () => {
        const { cart, owner } = await accountsCart()

        const { attempt_id } = await pressPay(cart, owner)

        const { session } = await sessionOf(cart)
        const notes = { attempt_id, cart_id: cart, medusa_session_id: session.id }
        const body = { amount: 84900, currency: "INR", receipt: attempt_id, notes }
        expect(razorpay.asked).toEqual([{ call: "POST /orders", body }])
      })

      it("tells the browser the order and the key's id, and keeps the secret", async () => {
        const { cart, owner } = await accountsCart()

        const attempt = await pressPay(cart, owner)

        const { session } = await sessionOf(cart)
        expect(attempt.razorpay).toEqual({
          key_id: process.env.RAZORPAY_KEY_ID,
          order_id: "order_Test1",
          amount: 84900,
          currency: "INR",
        })
        expect(session.data).toMatchObject({ razorpay_order_id: "order_Test1", amount: 84900 })
        const secret = String(process.env.RAZORPAY_KEY_SECRET)
        expect(JSON.stringify([attempt, session])).not.toContain(secret)
      })

      it("makes no Razorpay order on Medusa's own route, whatever the browser sends", async () => {
        const { cart, key } = await cartToPayFor()

        const opened = await api.post("/store/payment-collections", { cart_id: cart }, key)
        const sessions = `/store/payment-collections/${opened.data.payment_collection.id}/payment-sessions`
        const sent = [undefined, { razorpay_order_id: "order_2", amount: 1 }]
        const refused = await Promise.all(
          sent.map((data) =>
            api.post(
              sessions,
              { provider_id: RAZORPAY, data },
              { ...key, validateStatus: () => true }
            )
          )
        )

        expect(refused.map(({ status }) => status)).toEqual([400, 400])
        expect(razorpay.asked).toEqual([])
      })

      it("is refused with unserviceable_pincode where no courier delivers, before Razorpay is asked", async () => {
        const { cart, key } = await cartToPayFor()
        const tura = checkoutAddress({ city: "Tura", province: "in-ml", postal_code: "794001" })
        await api.post(`/store/carts/${cart}`, { shipping_address: tura }, key)
        const opened = await api.post("/store/payment-collections", { cart_id: cart }, key)
        const sessions = `/store/payment-collections/${opened.data.payment_collection.id}/payment-sessions`

        const refused = await api.post(
          sessions,
          { provider_id: RAZORPAY },
          { ...key, validateStatus: () => true }
        )

        expect(refused.status).toBe(422)
        expect(refused.data).toMatchObject({
          code: "unserviceable_pincode",
          message: customerMessage("unserviceable_pincode"),
        })
        expect(razorpay.asked).toEqual([])
      })

      it("goes on while the courier can't be asked, since paying online needs no courier's word", async () => {
        const { cart, owner } = await accountsCart()
        const shipping_address = checkoutAddress({ postal_code: "990503" })
        await api.post(`/store/carts/${cart}`, { shipping_address }, owner)

        const attempt = await pressPay(cart, owner)

        expect(attempt.razorpay).toMatchObject({ order_id: "order_Test1", amount: 84900 })
        // No courier's estimate, so the order will hold no promise.
        const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "cart",
          fields: ["metadata"],
          filters: { id: cart },
        })
        expect(readCartMeta(data[0]!.metadata)).toEqual({
          v: 1,
          attempt_id: attempt.attempt_id,
          promise: null,
        })
      })

      it("needs a test key, so no real money can move", () => {
        const live = { keyId: "rzp_live_notARealKey", keySecret: "not-a-real-secret" }

        expect(() => RazorpayProvider.validateOptions(live)).toThrow("needs a test key")
      })
    })

    describe("a Razorpay payment", () => {
      it.each([
        ["nobody paid", [], /has not been paid/],
        ["less was paid", [{ amount: 100 }], /amount does not match/],
        ["the payment failed", [{ status: "failed" as const }], /has not been paid/],
        ["the money is in another currency", [{ currency: "USD" }], /currency does not match/],
        ["the payment is for another order", [{ order_id: "order_2" }], /does not belong/],
      ])("makes no order when %s", async (_, payments, why) => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        payments.forEach((payment) => razorpay.pay(payment))

        const { data } = await complete(cart, owner)

        // Medusa answers the cart and the reason when nothing is paid yet, and refuses when a
        // payment pays for something else (the old provider's INVALID_DATA, ADR 0103).
        const answer = data as { message?: string; error?: { message: string } }
        expect(data).not.toHaveProperty("order")
        expect(answer.message ?? answer.error?.message).toMatch(why)
      })

      it("makes an order that is paid, when Razorpay holds the whole amount", async () => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        razorpay.pay({ status: "failed" })
        razorpay.pay({ id: "pay_2" })

        const { data } = await complete(cart, owner)

        // Medusa's order route answers an order's own customer alone (ADR 0101), and this cart has
        // none, so the order is read through Query.
        const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
        const fields = [
          "payment_collections.payments.captured_at",
          "payment_collections.payments.data",
        ]
        const { data: orders } = await query.graph({
          entity: "order",
          fields,
          filters: { id: data.order.id },
        })
        expect(orders[0]?.payment_collections?.[0]?.payments).toEqual([
          expect.objectContaining({
            captured_at: expect.anything(),
            data: expect.objectContaining({ razorpay_payment_id: "pay_2" }),
          }),
        ])
      })

      it("makes an order above the limit for cash", async () => {
        const { cart, owner } = await accountsCart(6000)
        await pressPay(cart, owner)
        razorpay.pay()

        const { data } = await complete(cart, owner)

        expect(data).toMatchObject({ type: "order", order: { total: 6000 } })
      })

      // The payment that Razorpay lists decides. Details that it didn't sign count for nothing (ADR 0210).
      it.each([
        ["takes", "Razorpay made", SIGNATURE],
        ["goes by Razorpay's own list beside", "nobody made", SIGNATURE.replace("2", "3")],
      ])("%s a signature that %s", async (_, __, razorpay_signature) => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        const { path } = await sessionOf(cart)
        razorpay.pay()
        const client_data = { razorpay_payment_id: "pay_Test1", razorpay_signature }
        await api.post(path, { client_data }, owner)

        const { status, data } = await complete(cart, owner)

        expect(status).toBe(200)
        expect(data).toMatchObject({ type: "order", order: { total: 849 } })
      })
    })

    it.each([
      ["the same", 1],
      ["a bigger", 3],
    ])("pays for its own bag, and for no other with %s total", async (_, quantity) => {
      const { cart, owner, region, variant } = await accountsCart()
      await pressPay(cart, owner)
      razorpay.pay()
      await complete(cart, owner)
      const another = await cartOf(variant, quantity, region, owner)
      // The browser asks for an order while Razorpay is still making the second bag's payment.
      const statuses: number[] = []
      razorpay.meanwhile(async () => {
        statuses.push((await complete(another, owner)).status)
      })

      // Around the store's start, on Medusa's own route, with the first bag's paid order. The bag
      // holds no live payment attempt, so the order hook refuses it first (ADR 0137).
      const paidFor = { razorpay_order_id: "order_Test1", amount: 84900, currency: "INR" }
      await startToPay(another, owner, { ...paidFor, ...(await asIfHeld(another, owner)) })

      expect(statuses).toEqual([409])
    })

    describe("after a Razorpay payment", () => {
      it("needs a new session when the bag changes", async () => {
        const { cart, owner, variant } = await accountsCart()
        await pressPay(cart, owner)
        razorpay.pay()
        const item = { variant_id: variant, quantity: 1 }
        await api.post(`/store/carts/${cart}/line-items`, item, owner)

        const { status, data } = await complete(cart, owner)

        expect(status).toBe(400)
        expect(data.message).toBe("Payment sessions are required to complete cart")
      })

      it("makes no order when Medusa brings back a payment for an older total", async () => {
        const { cart, key, variant } = await cartToPayFor()
        const held = await asIfHeld(cart, key)
        await startToPay(cart, key, held)
        // The bag grows while Razorpay makes the order of a second start, so that start fails.
        razorpay.meanwhile(async () => {
          const more = { variant_id: variant, quantity: 2 }
          await api.post(`/store/carts/${cart}/line-items`, more, key)
        })
        await expect(startToPay(cart, key, held)).rejects.toThrow()
        const { amount } = razorpay.pay()

        const { status, data } = await complete(cart, key)

        expect(amount).toBe(84900)
        expect(status).toBe(400)
        expect(data.message).toBe("This payment is for another total.")
      })

      it("makes no cash order for an older total either", async () => {
        const { cart, key, variant } = await cartToPayFor()
        await startToPay(cart, key, undefined, CASH_ON_DELIVERY)
        // The bag grows while a start with Razorpay is under way, so that start fails.
        razorpay.meanwhile(async () => {
          const more = { variant_id: variant, quantity: 2 }
          await api.post(`/store/carts/${cart}/line-items`, more, key)
        })
        await expect(startToPay(cart, key, await asIfHeld(cart, key))).rejects.toThrow()

        const { status, data } = await complete(cart, key)

        expect(status).toBe(400)
        expect(data.message).toBe("This payment is for another total.")
      })

      it("keeps nothing about the payer but the payment's id", async () => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        razorpay.pay()
        await complete(cart, owner)

        const [payment] = await getContainer().resolve(Modules.PAYMENT).listPayments({})

        expect(payment.data).toMatchObject({ razorpay_payment_id: "pay_Test1" })
        expect(JSON.stringify(payment)).not.toContain("asha@example.com")
      })

      const capture = {
        call: "POST /payments/pay_Test1/capture",
        body: { amount: 84900, currency: "INR" },
      }
      it.each([
        ["takes the money once, when Razorpay holds it", "authorized" as const, [capture]],
        ["takes nothing more, when Razorpay took it by itself", "captured" as const, []],
      ])("%s", async (_, later, expected) => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        const held = razorpay.pay({ status: "authorized" })
        await complete(cart, owner)
        held.status = later
        const payments = getContainer().resolve(Modules.PAYMENT)
        const [payment] = await payments.listPayments({})

        await payments.capturePayment({ payment_id: payment.id })

        expect(razorpay.asked.filter(({ call }) => call.endsWith("/capture"))).toEqual(expected)
      })

      it("gives the money back, in paise", async () => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        razorpay.pay()
        await complete(cart, owner)
        const payments = getContainer().resolve(Modules.PAYMENT)
        const [payment] = await payments.listPayments({})

        await payments.refundPayment({ payment_id: payment.id, amount: 100 })

        const refunds = razorpay.asked.filter(({ call }) => call.includes("/refund"))
        const receipt = expect.stringMatching(/^ref_/)
        const body = { amount: 10000, receipt, speed: "optimum", notes: {} }
        expect(refunds).toEqual([
          { call: "GET /payments/pay_Test1/refunds", body: {} },
          { call: "POST /payments/pay_Test1/refund", body },
        ])
      })
    })

    describe("a delivery from Razorpay's webhook", () => {
      /** Sends a delivery as Razorpay does: its bytes as they were signed, and its headers. */
      async function send({ body, headers }: Delivery, path = WEBHOOK) {
        const { status } = await api.post(path, body, { headers, validateStatus: () => true })
        return status
      }

      /** The orders that a cart became: none, or one. */
      async function ordersOf(cart: string) {
        const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
        const fields = ["order_id"]
        const { data } = await query.graph({
          entity: "order_cart",
          fields,
          filters: { cart_id: cart },
        })
        return data.map(({ order_id }) => String(order_id))
      }

      /**
       * Waits for the cart's order and its payment. Medusa makes the order a few seconds after the
       * delivery and takes the payment some steps later, so the order alone comes too early.
       */
      async function paidOrderOf(cart: string) {
        const payments = getContainer().resolve(Modules.PAYMENT)
        for (let tries = 0; tries < 40; tries += 1) {
          const [order] = await ordersOf(cart)
          const taken = await payments.listPayments({ captured_at: { $ne: null } })
          if (order && taken.length > 0) return order
          await sleep(500)
        }
        throw new Error("No paid order came from the delivery.")
      }

      it("makes the order of a paid cart whose browser never comes back", async () => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        razorpay.pay()

        expect(await send(razorpay.deliver("order.paid"))).toBe(200)

        const order = await paidOrderOf(cart)
        const payments = await getContainer().resolve(Modules.PAYMENT).listPayments({})
        expect(payments).toEqual([
          expect.objectContaining({ provider_id: RAZORPAY, captured_at: expect.anything() }),
        ])
        // The browser comes back after the delivery: its press gets the order Medusa made.
        const { data } = await complete(cart, owner)
        expect(data).toMatchObject({ type: "order", order: { id: order } })
      })

      it("makes one order however often, and in whatever order, the deliveries and the press come", async () => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        razorpay.pay({ id: "pay_Failed", status: "failed" })
        razorpay.pay()

        for (const event of ["order.paid", "payment.captured", "payment.failed", "order.paid"]) {
          expect(await send(razorpay.deliver(event))).toBe(200)
        }
        const { data } = await complete(cart, owner)
        await sleep(WEBHOOK_DELAY_MS + 3_000)

        expect(await ordersOf(cart)).toEqual([data.order.id])
        expect(await getContainer().resolve(Modules.PAYMENT).listPayments({})).toHaveLength(1)
        expect(razorpay.asked.filter(({ call }) => call.includes("/refund"))).toEqual([])
      })

      it("makes no order, of this cart or another, from a delivery whose session the bag dropped", async () => {
        // Another shopper's paid cart, which Medusa's own workflow would complete in its place.
        const { cart: another, key, owner, region, variant } = await accountsCart()
        await pressPay(another, owner)
        razorpay.pay({ id: "pay_Another" })
        const bela = { headers: { ...key.headers, ...(await accountHolder(api, key.headers)) } }
        const cart = await cartOf(variant, 1, region, bela)
        await pressPay(cart, bela)
        razorpay.pay({ id: "pay_Dropped" })
        // The bag changes while Razorpay's window is open, so Medusa drops the session.
        const more = { variant_id: variant, quantity: 1 }
        await api.post(`/store/carts/${cart}/line-items`, more, bela)

        expect(await send(razorpay.deliver("order.paid"))).toBe(200)
        await sleep(WEBHOOK_DELAY_MS + 3_000)

        expect(await ordersOf(another)).toEqual([])
        expect(await ordersOf(cart)).toEqual([])
      })

      it("refuses a delivery that Razorpay didn't sign before Medusa keeps it, and makes nothing", async () => {
        const { cart, owner } = await accountsCart()
        await pressPay(cart, owner)
        razorpay.pay()
        const paid = razorpay.deliver("order.paid")
        const { "x-razorpay-signature": _signature, ...unsigned } = paid.headers

        for (const forged of [
          { ...paid, headers: unsigned },
          { ...paid, headers: { ...unsigned, "x-razorpay-signature": "0".repeat(64) } },
          razorpay.deliver("order.paid", "another-secret"),
          // The same event written another way: the signature is over the bytes as they came.
          { ...paid, body: JSON.stringify(JSON.parse(paid.body), null, 2) },
        ]) {
          expect(await send(forged)).toBe(400)
        }
        expect(await send(paid, "/hooks/payment/cod_cod")).toBe(404)
        await sleep(WEBHOOK_DELAY_MS + 3_000)

        expect(await ordersOf(cart)).toEqual([])
      })
    })
  },
})
