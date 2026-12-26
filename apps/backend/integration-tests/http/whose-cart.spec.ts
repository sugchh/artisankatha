import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { checkoutAddress } from "../helpers/address"
import { checkoutSteps } from "../helpers/cart"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, type Caller } from "../helpers/shopper"

jest.setTimeout(120 * 1000)

const ADDRESS = checkoutAddress({ first_name: "Bela", last_name: "Das", phone: "+919812345678" })

// An order asks Shiprocket about its delivery PIN code: the stand-in answers in the process.
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "whose-cart",
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, holdForCash } = checkoutSteps({ api, getContainer })

    /** A cart with a piece, an address and a way to deliver, tied to Asha's account as Pay ties it. */
    async function ashasCart() {
      const { cart, key, variant } = await cartToPayFor()
      const as = (headers: Record<string, string>): Caller => ({
        headers: { ...key.headers, ...headers },
        validateStatus: () => true,
      })
      const asha = as(await accountHolder(api, key.headers))
      const bela = as(await accountHolder(api, key.headers))
      const stranger = as({})
      expect((await api.post(`/store/carts/${cart}/customer`, {}, asha)).status).toBe(200)
      return { cart, variant, asha, bela, stranger }
    }

    /** The cart as a caller reads it: whose it is, where it goes, and whether it can be paid. */
    async function seenBy(cart: string, caller: Caller) {
      // Medusa answers whose cart it is when asked for `customer.id`, not `customer_id`.
      const fields = "customer.id,*shipping_address,*items,payment_collection.id"
      return api.get(`/store/carts/${cart}?fields=${fields}`, caller)
    }

    describe("a cart", () => {
      it("answers to its id alone while it has no customer, as a bag before Sign in", async () => {
        const { cart, key } = await cartToPayFor()

        const { status, data } = await api.get(`/store/carts/${cart}`, key)

        expect(status).toBe(200)
        expect(data.cart.id).toBe(cart)
      })

      it("answers its customer's token, and 404 to anyone else, as for a cart that doesn't exist", async () => {
        const { cart, asha, bela, stranger } = await ashasCart()
        const missing = "cart_01KD000000000000000000000Z"

        const answers = await Promise.all([asha, bela, stranger].map((who) => seenBy(cart, who)))
        const none = await seenBy(missing, stranger)
        // Medusa's own move asks for a token first: unguarded, a missing cart would answer 401.
        const moves = [cart, missing].map((id) =>
          api.post(`/store/carts/${id}/customer`, {}, stranger)
        )

        expect(answers.map(({ status }) => status)).toEqual([200, 404, 404])
        expect(answers[1]!.data.message).toBe(`Cart with id '${cart}' not found`)
        const missingWords = `Cart with id '${missing}' not found`
        expect(none.data).toEqual({ ...answers[2]!.data, message: missingWords })
        expect((await Promise.all(moves)).map(({ status }) => status)).toEqual([404, 404])
      })

      it("is changed, moved, paid and ordered by nobody but its customer", async () => {
        const { cart, variant, asha, bela, stranger } = await ashasCart()
        const before = (await seenBy(cart, asha)).data.cart

        for (const who of [bela, stranger]) {
          const tries = [
            api.post(`/store/carts/${cart}`, { shipping_address: ADDRESS }, who),
            api.post(`/store/carts/${cart}/line-items`, { variant_id: variant, quantity: 1 }, who),
            api.post(`/store/carts/${cart}/customer`, {}, who),
            api.post("/store/payment-collections", { cart_id: cart }, who),
            api.post(`/store/carts/${cart}/complete`, {}, who),
          ]
          expect((await Promise.all(tries)).map(({ status }) => status)).toEqual([
            404, 404, 404, 404, 404,
          ])
        }
        expect((await seenBy(cart, asha)).data.cart).toEqual(before)
      })

      // The store's hold comes first (ADR 0137), then Medusa's own route makes the order.
      it("is paid in cash and ordered by its customer, through the same routes", async () => {
        const { cart, asha } = await ashasCart()

        await holdForCash(cart)
        const { data } = await api.post(`/store/carts/${cart}/complete`, {}, asha)

        const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
        const { data: orders } = await query.graph({
          entity: "order",
          fields: ["customer_id"],
          filters: { id: data.order.id },
        })
        expect(orders[0]?.customer_id).toBe((await seenBy(cart, asha)).data.cart.customer.id)
      })

      // The store's own (ADR 0203): a page that was drawn from a bag asks for the order that it became.
      it("names the order it became to its customer alone, and anyone else hears what they hear of a cart that doesn't exist", async () => {
        const { cart, asha, bela, stranger } = await ashasCart()
        const missing = "cart_01KD000000000000000000000Z"
        const orderOf = (id: string, who: Caller) => api.get(`/store/carts/${id}/order`, who)
        /** All that an answer holds but its time, with the cart it was asked about taken out of its words. */
        const heard = async (id: string, who: Caller) => {
          const { status, data, headers } = await orderOf(id, who)
          const { date: _date, etag: _etag, ...rest } = headers
          return JSON.stringify({ status, data, rest }).replaceAll(id, "the cart")
        }
        const nothingHeard = async () => {
          for (const who of [bela, stranger]) {
            const of = await heard(missing, who)
            expect(of).toContain("Cart with id 'the cart' not found")
            expect(await heard(cart, who)).toBe(of)
          }
        }

        expect(await orderOf(cart, asha)).toMatchObject({ status: 200, data: { order: null } })
        await nothingHeard()

        await holdForCash(cart)
        const { data } = await api.post(`/store/carts/${cart}/complete`, {}, asha)

        expect(await orderOf(cart, asha)).toMatchObject({
          ...{ status: 200, data: { order: { id: data.order.id } } },
        })
        await nothingHeard()
      })

      it("keeps its lines when another cart's address names one of them (Issue 42)", async () => {
        const { cart, variant, asha, stranger } = await ashasCart()
        const [line] = (await seenBy(cart, asha)).data.cart.items
        const { regions } = (await api.get("/store/regions", stranger)).data
        const items = [{ variant_id: variant, quantity: 1 }]
        const body = { region_id: regions[0].id, items }
        const other: string = (await api.post("/store/carts", body, stranger)).data.cart.id

        const deleted = await api.delete(`/store/carts/${other}/line-items/${line.id}`, stranger)

        expect(deleted.status).toBe(404)
        expect((await seenBy(cart, asha)).data.cart.items).toHaveLength(1)
      })
    })
  },
})
