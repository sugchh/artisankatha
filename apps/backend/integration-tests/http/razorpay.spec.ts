import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import RazorpayProvider from "../../src/modules/razorpay/service"
import { CASH_ON_DELIVERY, RAZORPAY } from "../../src/scripts/setup-store"
import { checkoutSteps } from "../helpers/cart"
import { standInRazorpay } from "../helpers/razorpay"

jest.setTimeout(60 * 1000)

// Every request to Razorpay goes to this stand-in. The keys in setup.js are nobody's.
const razorpay = standInRazorpay()
beforeEach(() => razorpay.reset())

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, complete } = checkoutSteps({ api, getContainer })

    /** Opens a payment session with Razorpay, and answers what a browser would get. */
    async function startToPay(cart: string, key: object, data?: object) {
      const opened = await api.post("/store/payment-collections", { cart_id: cart }, key)
      const sessions = `/store/payment-collections/${opened.data.payment_collection.id}/payment-sessions`
      const answer = await api.post(sessions, { provider_id: RAZORPAY, data }, key)
      const [session] = answer.data.payment_collection.payment_sessions
      return { session, path: `${sessions}/${session.id}` }
    }

    describe("the start of a Razorpay payment", () => {
      it("is a way to pay that the region offers beside cash", async () => {
        const { key, region } = await cartToPayFor()

        const { data } = await api.get(`/store/payment-providers?region_id=${region}`, key)

        const ids = data.payment_providers.map((provider: { id: string }) => provider.id)
        expect(ids.sort()).toEqual([RAZORPAY, CASH_ON_DELIVERY])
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

        const read = await api.get(`/store/orders/${data.order.id}?fields=payment_status`, key)
        expect(read.data.order.payment_status).toBe("captured")
      })
    })
  },
})
