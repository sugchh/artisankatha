import { Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { CASH_ON_DELIVERY, setupStore } from "../../src/scripts/setup-store"

jest.setTimeout(60 * 1000)

const ADDRESS = {
  first_name: "Asha",
  last_name: "Rao",
  phone: "+919876543210",
  address_1: "Flat 4B",
  address_2: "12 Lake Road",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700019",
  country_code: "in",
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    /** A cart with one piece at ₹750, an address and a way to deliver: all but the payment. */
    async function cartToPayFor() {
      const container = getContainer()
      const { publishableKey } = await setupStore(container)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({})
      const { result: pieces } = await createProductsWorkflow(container).run({
        input: {
          products: [
            {
              title: "Sky Blue Floral Diary",
              status: ProductStatus.PUBLISHED,
              options: [{ title: "Default", values: ["Default"] }],
              variants: [
                {
                  title: "Default",
                  options: { Default: "Default" },
                  manage_inventory: false,
                  prices: [{ currency_code: "inr", amount: 750 }],
                },
              ],
              sales_channels: [{ id: channel.id }],
            },
          ],
        },
      })

      const key = { headers: { "x-publishable-api-key": publishableKey } }
      const { regions } = (await api.get("/store/regions", key)).data
      const items = [{ variant_id: pieces[0].variants[0].id, quantity: 1 }]
      const opened = await api.post("/store/carts", { region_id: regions[0].id, items }, key)
      const cart: string = opened.data.cart.id
      await api.post(`/store/carts/${cart}`, { shipping_address: ADDRESS }, key)
      const { shipping_options } = (await api.get(`/store/shipping-options?cart_id=${cart}`, key))
        .data
      const method = { option_id: shipping_options[0].id }
      await api.post(`/store/carts/${cart}/shipping-methods`, method, key)
      return { cart, key, region: regions[0].id as string }
    }

    /** Opens the cart's payment collection, and asks for a session with the cash provider. */
    async function payInCash(cart: string, key: object) {
      const { data } = await api.post("/store/payment-collections", { cart_id: cart }, key)
      const sessions = `/store/payment-collections/${data.payment_collection.id}/payment-sessions`
      await api.post(sessions, { provider_id: CASH_ON_DELIVERY }, key)
    }

    /** Asks Medusa to turn the cart into an order. A refusal is answered, not thrown. */
    async function complete(cart: string, key: object) {
      const refused = (error: { response: unknown }) => error.response
      const answer = await api.post(`/store/carts/${cart}/complete`, {}, key).catch(refused)
      return answer as { status: number; data: { message?: string; order: { id: string } } }
    }

    describe("a cash-on-delivery order", () => {
      it("is a way to pay that the region offers", async () => {
        const { key, region } = await cartToPayFor()

        const { data } = await api.get(`/store/payment-providers?region_id=${region}`, key)

        expect(data.payment_providers).toMatchObject([{ id: CASH_ON_DELIVERY }])
      })

      it("is refused while the cart has no payment", async () => {
        const { cart, key } = await cartToPayFor()

        const { status, data } = await complete(cart, key)

        expect(status).toBe(400)
        expect(data.message).toBe("Payment collection has not been initiated for cart")
      })

      it("is placed once, for the pieces and their delivery", async () => {
        const { cart, key } = await cartToPayFor()
        await payInCash(cart, key)

        const first = await complete(cart, key)
        const second = await complete(cart, key)

        expect(first.data).toMatchObject({
          type: "order",
          order: { total: 849, shipping_total: 99 },
        })
        expect(second.data.order.id).toBe(first.data.order.id)
      })

      it("is authorized and not captured, because the cash comes with the parcel", async () => {
        const { cart, key } = await cartToPayFor()
        await payInCash(cart, key)
        const { data } = await complete(cart, key)

        const read = await api.get(`/store/orders/${data.order.id}?fields=payment_status`, key)

        expect(read.data.order.payment_status).toBe("authorized")
      })
    })

    /** Registers a shopper, and answers the headers that a request of theirs carries. */
    async function signedIn(email: string, key: { headers: object }) {
      const login = { email, password: "not-a-real-password" }
      const as = (token: string) => ({
        headers: { ...key.headers, authorization: `Bearer ${token}` },
      })
      const opened = await api.post("/auth/customer/emailpass/register", login)
      await api.post("/store/customers", { email }, as(opened.data.token))
      const { data } = await api.post("/auth/customer/emailpass", login)
      return as(data.token)
    }

    /** The ids that Medusa answers when this reader asks for one order by its id. */
    /** The ids that Medusa answers when this reader asks for one order by its id. */
    async function idsRead(id: string, reader: object): Promise<string[]> {
      const { data } = await api.get(`/store/orders?id=${id}`, reader)
      return data.orders.map((order: { id: string }) => order.id)
    }

    describe("a customer's order", () => {
      it("is read by its customer, and by nobody else", async () => {
        const { cart, key } = await cartToPayFor()
        const asha = await signedIn("asha@example.com", key)
        const bela = await signedIn("bela@example.com", key)
        await api.post(`/store/carts/${cart}/customer`, {}, asha)
        await payInCash(cart, key)
        const { id } = (await complete(cart, key)).data.order

        expect(await idsRead(id, asha)).toEqual([id])
        expect(await idsRead(id, bela)).toEqual([])
        await expect(idsRead(id, key)).rejects.toMatchObject({ response: { status: 401 } })
      })
    })
  },
})
