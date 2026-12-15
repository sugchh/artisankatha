import { randomInt, randomUUID } from "node:crypto"

import { CASH_ON_DELIVERY, CLIENT_IP_HEADER, customerMessage } from "@artisankatha/shared"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import { checkoutSteps } from "../helpers/cart"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(60 * 1000)

// An order asks Shiprocket about its delivery PIN code: the stand-in answers in the process.
standInShiprocket()

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, complete } = checkoutSteps({ api, getContainer })

    /** Opens the cart's payment collection, and asks for a session with the cash provider. */
    async function payInCash(cart: string, key: object) {
      const { data } = await api.post("/store/payment-collections", { cart_id: cart }, key)
      const sessions = `/store/payment-collections/${data.payment_collection.id}/payment-sessions`
      await api.post(sessions, { provider_id: CASH_ON_DELIVERY }, key)
    }

    /** A cart to pay for, moved to a new account as Pay moves it, and the headers of that account. */
    async function ownedCart(price?: number) {
      const { cart, key, product } = await cartToPayFor(price)
      const owner = await signedIn(`shopper-${randomUUID()}@example.com`, key)
      await api.post(`/store/carts/${cart}/customer`, {}, owner)
      return { cart, key, owner, product }
    }

    describe("a cash-on-delivery order", () => {
      it("is a way to pay that the region offers", async () => {
        const { key, region } = await cartToPayFor()

        const { data } = await api.get(`/store/payment-providers?region_id=${region}`, key)

        const cash = expect.objectContaining({ id: CASH_ON_DELIVERY })
        expect(data.payment_providers).toContainEqual(cash)
      })

      it("is refused while the cart has no payment", async () => {
        const { cart, key } = await cartToPayFor()

        const { status, data } = await complete(cart, key)

        expect(status).toBe(400)
        expect(data.message).toBe("Payment collection has not been initiated for cart")
      })

      it("is placed once, for the pieces and their delivery", async () => {
        const { cart, owner } = await ownedCart()
        await payInCash(cart, owner)

        const first = await complete(cart, owner)
        const second = await complete(cart, owner)

        expect(first.data).toMatchObject({
          type: "order",
          order: { total: 849, shipping_total: 99 },
        })
        expect(second.data.order.id).toBe(first.data.order.id)
      })

      it("is placed for ₹5,000, the most that may be paid in cash", async () => {
        const { cart, owner } = await ownedCart(5000)
        await payInCash(cart, owner)

        const { data } = await complete(cart, owner)

        expect(data).toMatchObject({ type: "order", order: { total: 5000 } })
      })

      it("is refused above ₹5,000, also for a request that skips the checkout page", async () => {
        const { cart, owner } = await ownedCart(5001)
        await payInCash(cart, owner)

        const { status, data } = await complete(cart, owner)

        expect(status).toBe(422)
        expect(data.message).toBe(customerMessage("order_over_limit"))
      })

      it("is refused for a piece whose facts take no cash, also through Medusa's own routes", async () => {
        const { cart, owner, product } = await ownedCart()
        await upsertProductDetailsWorkflow(getContainer()).run({
          input: { product_id: product, details: { cod_eligible: false } },
        })
        await payInCash(cart, owner)

        const { status, data } = await complete(cart, owner)

        expect(status).toBe(422)
        expect(data.message).toBe(customerMessage("piece_not_eligible"))
      })

      it("is authorized and not captured, because the cash comes with the parcel", async () => {
        const { cart, owner } = await ownedCart()
        await payInCash(cart, owner)
        const { data } = await complete(cart, owner)

        const read = await api.get(`/store/orders/${data.order.id}?fields=payment_status`, owner)

        expect(read.data.order.payment_status).toBe("authorized")
      })

      it("is refused for a bag that no account holds, also through Medusa's own routes", async () => {
        const { cart, key } = await cartToPayFor()
        await payInCash(cart, key)

        const { status, data } = await complete(cart, key)

        expect(status).toBe(403)
        expect(data.message).toBe(customerMessage("sign_in_required"))
      })
    })

    /** Registers a shopper, and answers the headers that a request of theirs carries. */
    async function signedIn(email: string, key: { headers: object }) {
      const login = { email, password: "not-a-real-password" }
      const as = (token: string) => ({
        headers: { ...key.headers, authorization: `Bearer ${token}` },
      })
      // From an address of its own, so Register's limit on tries counts no run against another.
      const address = `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`
      const opened = await api.post("/auth/customer/emailpass/register", login, {
        headers: { [CLIENT_IP_HEADER]: address },
      })
      await api.post("/store/customers", { email }, as(opened.data.token))
      const { data } = await api.post("/auth/customer/emailpass", login)
      return as(data.token)
    }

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
        // Asha's cart now, so only her token pays for it and orders it (ADR 0098).
        await payInCash(cart, asha)
        const { id } = (await complete(cart, asha)).data.order

        expect(await idsRead(id, asha)).toEqual([id])
        expect(await idsRead(id, bela)).toEqual([])
        await expect(idsRead(id, key)).rejects.toMatchObject({ response: { status: 401 } })
      })
    })
  },
})
