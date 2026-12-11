import { CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import RazorpayProvider from "../../src/modules/razorpay/service"
import { checkoutSteps } from "../helpers/cart"
import { standInRazorpay } from "../helpers/razorpay"

jest.setTimeout(60 * 1000)

// Every request to Razorpay goes to this stand-in. The keys in setup.js are nobody's.
const razorpay = standInRazorpay()
beforeEach(() => razorpay.reset())

// Made with openssl: printf 'order_Test1|pay_Test1' | openssl dgst -sha256 -hmac 'not-a-real-secret'
const SIGNATURE = "74f9b9a673d10e8c49d1667be8e68af36a04d251654238ce8f3cd9d4e8ba660b"

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, cartOf, complete } = checkoutSteps({ api, getContainer })

    /** Opens a payment session with Razorpay, and answers what a browser would get. */
    async function startToPay(cart: string, key: object, data?: object, provider_id = RAZORPAY) {
      const opened = await api.post("/store/payment-collections", { cart_id: cart }, key)
      const sessions = `/store/payment-collections/${opened.data.payment_collection.id}/payment-sessions`
      const answer = await api.post(sessions, { provider_id, data }, key)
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

      it("asks Razorpay for one order of the cart's total, in paise", async () => {
        const { cart, key } = await cartToPayFor()

        const { session } = await startToPay(cart, key)

        const body = { amount: 84900, currency: "INR", receipt: session.id }
        expect(razorpay.asked).toEqual([{ call: "POST /orders", body }])
      })

      it("tells the browser the order and the key's id, and keeps the secret", async () => {
        const { cart, key } = await cartToPayFor()

        const { session } = await startToPay(cart, key)

        const order = { razorpay_order_id: "order_Test1", amount: 84900, currency: "INR" }
        expect(session.data).toEqual({ ...order, key_id: process.env.RAZORPAY_KEY_ID })
        expect(JSON.stringify(session)).not.toContain(process.env.RAZORPAY_KEY_SECRET)
      })

      it("isn't moved by an order or an amount that the browser sends", async () => {
        const { cart, key } = await cartToPayFor()

        const { session } = await startToPay(cart, key, { razorpay_order_id: "order_2", amount: 1 })

        expect(session.data).toMatchObject({ razorpay_order_id: "order_Test1", amount: 84900 })
      })

      it("needs a test key, so no real money can move", () => {
        const live = { keyId: "rzp_live_notARealKey", keySecret: "not-a-real-secret" }

        expect(() => RazorpayProvider.validateOptions(live)).toThrow("needs a test key")
      })
    })

    describe("a Razorpay payment", () => {
      it.each([
        ["nobody paid", []],
        ["less was paid", [{ amount: 100 }]],
        ["the payment failed", [{ status: "failed" as const }]],
        ["the money is in another currency", [{ currency: "USD" }]],
        ["the payment is for another order", [{ order_id: "order_2" }]],
      ])("makes no order when %s", async (_, payments) => {
        const { cart, key } = await cartToPayFor()
        await startToPay(cart, key)
        payments.forEach((payment) => razorpay.pay(payment))

        const { data } = await complete(cart, key)

        expect(data.type).toBe("cart")
      })

      it("makes an order that is paid, when Razorpay holds the whole amount", async () => {
        const { cart, key } = await cartToPayFor()
        await startToPay(cart, key)
        razorpay.pay({ status: "failed" })
        razorpay.pay({ id: "pay_2" })

        const { data } = await complete(cart, key)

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
        const { cart, key } = await cartToPayFor(6000)
        await startToPay(cart, key)
        razorpay.pay()

        const { data } = await complete(cart, key)

        expect(data).toMatchObject({ type: "order", order: { total: 6000 } })
      })

      it.each([
        ["takes", "Razorpay made", SIGNATURE, 200],
        ["refuses", "nobody made", SIGNATURE.replace("2", "3"), 400],
      ])("%s a signature that %s", async (_, __, razorpay_signature, expected) => {
        const { cart, key } = await cartToPayFor()
        const { path } = await startToPay(cart, key)
        razorpay.pay()
        const client_data = { razorpay_payment_id: "pay_Test1", razorpay_signature }
        await api.post(path, { client_data }, key)

        const { status } = await complete(cart, key)

        expect(status).toBe(expected)
      })
    })

    it.each([
      ["the same", 1],
      ["a bigger", 3],
    ])("pays for its own bag, and for no other with %s total", async (_, quantity) => {
      const { cart, key, region, variant } = await cartToPayFor()
      await startToPay(cart, key)
      razorpay.pay()
      await complete(cart, key)
      const another = await cartOf(variant, quantity, region, key)
      // The browser asks for an order while Razorpay is still making the second bag's payment.
      const statuses: number[] = []
      razorpay.meanwhile(async () => {
        statuses.push((await complete(another, key)).status)
      })

      const paidFor = { razorpay_order_id: "order_Test1", amount: 84900, currency: "INR" }
      await startToPay(another, key, { ...paidFor, key_id: process.env.RAZORPAY_KEY_ID })

      expect(statuses).toEqual([400])
    })

    describe("after a Razorpay payment", () => {
      it("needs a new session when the bag changes", async () => {
        const { cart, key, variant } = await cartToPayFor()
        await startToPay(cart, key)
        razorpay.pay()
        const item = { variant_id: variant, quantity: 1 }
        await api.post(`/store/carts/${cart}/line-items`, item, key)

        const { status, data } = await complete(cart, key)

        expect(status).toBe(400)
        expect(data.message).toBe("Payment sessions are required to complete cart")
      })

      it("makes no order when Medusa brings back a payment for an older total", async () => {
        const { cart, key, variant } = await cartToPayFor()
        await startToPay(cart, key)
        // The bag grows while Razorpay makes the order of a second start, so that start fails.
        razorpay.meanwhile(async () => {
          const more = { variant_id: variant, quantity: 2 }
          await api.post(`/store/carts/${cart}/line-items`, more, key)
        })
        await expect(startToPay(cart, key)).rejects.toThrow()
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
        await expect(startToPay(cart, key)).rejects.toThrow()

        const { status, data } = await complete(cart, key)

        expect(status).toBe(400)
        expect(data.message).toBe("This payment is for another total.")
      })

      it("keeps nothing about the payer but the payment's id", async () => {
        const { cart, key } = await cartToPayFor()
        await startToPay(cart, key)
        razorpay.pay()
        await complete(cart, key)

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
        const { cart, key } = await cartToPayFor()
        await startToPay(cart, key)
        const held = razorpay.pay({ status: "authorized" })
        await complete(cart, key)
        held.status = later
        const payments = getContainer().resolve(Modules.PAYMENT)
        const [payment] = await payments.listPayments({})

        await payments.capturePayment({ payment_id: payment.id })

        expect(razorpay.asked.filter(({ call }) => call.endsWith("/capture"))).toEqual(expected)
      })

      it("gives the money back, in paise", async () => {
        const { cart, key } = await cartToPayFor()
        await startToPay(cart, key)
        razorpay.pay()
        await complete(cart, key)
        const payments = getContainer().resolve(Modules.PAYMENT)
        const [payment] = await payments.listPayments({})

        await payments.refundPayment({ payment_id: payment.id, amount: 100 })

        const refunds = razorpay.asked.filter(({ call }) => call.endsWith("/refund"))
        const body = { amount: 10000, receipt: expect.stringMatching(/^ref_/) }
        expect(refunds).toEqual([{ call: "POST /payments/pay_Test1/refund", body }])
      })
    })
  },
})
