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
  },
})
