import { CLIENT_IP_HEADER } from "@artisankatha/shared"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { checkoutSteps } from "../helpers/cart"
import { accountHolder, clientIp } from "../helpers/shopper"

jest.setTimeout(120 * 1000)

// The receipt route: an order as plain text for its customer. A piece costs ₹750 here, and
// delivery ₹99 below ₹1,500.

medusaIntegrationTestRunner({
  moduleName: "order-receipt",
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor } = checkoutSteps({ api, getContainer })
    const answered = { validateStatus: () => true }

    /** A cash order of Asha's, placed as Place order places it; its id, and Asha's headers. */
    async function ashasOrder() {
      const { cart, key } = await cartToPayFor()
      const asha = { headers: { ...key.headers, ...(await accountHolder(api, key.headers)) } }
      await api.post(`/store/carts/${cart}/customer`, {}, asha)
      const body = { provider: "cod", total_paise: 84_900 }
      const from = { headers: { ...asha.headers, [CLIENT_IP_HEADER]: clientIp() } }
      const { data } = await api.post(`/store/carts/${cart}/payment-attempts`, body, from)
      return { id: data.order.id as string, key, asha }
    }

    describe("the receipt", () => {
      it("answers the order's customer its pieces and total as plain text", async () => {
        const { id, asha } = await ashasOrder()

        const { status, headers, data } = await api.get(
          `/store/customers/me/orders/${id}/receipt`,
          { ...asha, ...answered }
        )

        expect(status).toBe(200)
        expect(headers["content-type"]).toMatch(/^text\/plain/)
        expect(data).toContain("1 × Sky Blue Floral Diary  ₹750")
        expect(data).toContain("Total  ₹849")
      })

      it("answers 401 to a caller with no customer's token", async () => {
        const { id, key } = await ashasOrder()

        const { status } = await api.get(`/store/customers/me/orders/${id}/receipt`, {
          ...key,
          ...answered,
        })

        expect(status).toBe(401)
      })

      it("answers 404 for an id that names no order", async () => {
        const { asha } = await ashasOrder()

        const { status } = await api.get("/store/customers/me/orders/order_none/receipt", {
          ...asha,
          ...answered,
        })

        expect(status).toBe(404)
      })
    })
  },
})
