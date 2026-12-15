import {
  ADDRESS_FIELD_ERRORS,
  ADDRESS_LENGTH_ERRORS,
  HIDDEN_CHARACTER_ERROR,
  ADDRESS_BODY_ERRORS,
} from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { checkoutAddress } from "../helpers/address"
import { checkoutSteps, payInCash } from "../helpers/cart"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, type Caller } from "../helpers/shopper"

jest.setTimeout(120 * 1000)

/** What the backend answers a request that holds a NUL character. */
const NUL_REFUSAL = "This request holds a NUL character, which the store can't keep."

// An order asks Shiprocket about its delivery PIN code: the stand-in answers in the process.
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "address-rule",
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, cartOf } = checkoutSteps({ api, getContainer })

    /** A cart with a piece, the checkout's address and a way to deliver, and who may write to it. */
    async function aCart() {
      const { cart, key, region, variant } = await cartToPayFor()
      const caller: Caller = { ...key, validateStatus: () => true }
      return { cart, region, variant, caller, another: () => cartOf(variant, 1, region, key) }
    }

    /** The status and the words of each answer. */
    const said = (answers: { status: number; data: { message?: string } }[]) =>
      answers.map(({ status, data }) => [status, data.message])

    describe("a cart's address", () => {
      it("is refused when the checkout would never write it, with its first wrong field's sentence", async () => {
        const { cart, caller } = await aCart()
        const answers = []
        for (const change of [
          { first_name: "x".repeat(5000) },
          { postal_code: "ABCDEF" },
          { province: "West Bengal" },
          { phone: "call me" },
          { city: "Kol\tkata" },
        ]) {
          const body = { shipping_address: checkoutAddress(change) }
          answers.push(await api.post(`/store/carts/${cart}`, body, caller))
        }

        expect(said(answers)).toEqual([
          [400, ADDRESS_LENGTH_ERRORS.first_name],
          [400, ADDRESS_FIELD_ERRORS.postal_code],
          [400, ADDRESS_FIELD_ERRORS.province],
          [400, ADDRESS_FIELD_ERRORS.phone],
          [400, HIDDEN_CHARACTER_ERROR],
        ])
      })

      it("is kept, with its landmark, when it comes as the checkout writes it", async () => {
        const { cart, caller } = await aCart()
        const address = checkoutAddress({ metadata: { v: 1, landmark: "Opposite the lake" } })

        const { status, data } = await api.post(
          `/store/carts/${cart}?fields=*shipping_address,*billing_address`,
          { shipping_address: address, billing_address: address },
          caller
        )

        expect(status).toBe(200)
        for (const kept of [data.cart.shipping_address, data.cart.billing_address]) {
          expect(kept).toMatchObject(address)
        }
      })

      it("is refused with another address's id, with a field the checkout never writes, or as an id alone", async () => {
        const { cart: ashasCart, region, caller, another } = await aCart()
        const seen = `/store/carts/${ashasCart}?fields=*shipping_address`
        const { data } = await api.get(seen, caller)
        const ashas: string = data.cart.shipping_address.id
        const cart = await another()
        const mallory = { ...checkoutAddress({ first_name: "Mallory" }), id: ashas }
        const company = { ...checkoutAddress(), company: "Lake Traders" }

        const answers = [
          // Medusa takes an address with an id on a change, and overwrites the address of that id.
          await api.post(`/store/carts/${cart}`, { billing_address: mallory }, caller),
          await api.post(`/store/carts/${cart}`, { billing_address: company }, caller),
          await api.post("/store/carts", { region_id: region, shipping_address: company }, caller),
          // A new cart takes an id alone in an address's place.
          await api.post("/store/carts", { region_id: region, shipping_address: ashas }, caller),
        ]

        const after = await api.get(seen, caller)
        expect(after.data.cart.shipping_address.first_name).toBe("Asha")
        expect(said(answers)).toEqual(Array(4).fill([400, ADDRESS_BODY_ERRORS.shape]))
      })
    })

    describe("an address the account keeps", () => {
      it("is refused when the checkout would never write it, and kept when it would", async () => {
        const { caller } = await aCart()
        const token = await accountHolder(api, caller.headers)
        const asha: Caller = { ...caller, headers: { ...caller.headers, ...token } }
        const path = "/store/customers/me/addresses"

        const refused = [
          await api.post(path, checkoutAddress({ last_name: "x".repeat(61) }), asha),
          await api.post(path, { ...checkoutAddress(), is_default_billing: true }, asha),
        ]
        const kept = await api.post(path, { ...checkoutAddress(), is_default_shipping: true }, asha)
        const id: string = kept.data.customer.addresses[0].id
        const changed = await api.post(
          `${path}/${id}`,
          checkoutAddress({ city: "Kol\tkata" }),
          asha
        )

        expect(said(refused)).toEqual([
          [400, ADDRESS_LENGTH_ERRORS.last_name],
          [400, ADDRESS_BODY_ERRORS.shape],
        ])
        expect(kept.status).toBe(200)
        expect(said([changed])).toEqual([[400, HIDDEN_CHARACTER_ERROR]])
        const { data } = await api.get(path, asha)
        expect(data.addresses.map(({ city }: { city: string }) => city)).toEqual(["Kolkata"])
      })
    })

    describe("an order", () => {
      it("is never placed for a bag whose delivery address the checkout didn't write", async () => {
        const { region, variant, caller } = await aCart()
        // Medusa writes a new cart's address with its region's one country, and nothing else.
        const items = [{ variant_id: variant, quantity: 1 }]
        const { data } = await api.post("/store/carts", { region_id: region, items }, caller)
        const cart: string = data.cart.id
        const listing = await api.get(`/store/shipping-options?cart_id=${cart}`, caller)
        const method = { option_id: listing.data.shipping_options[0].id }
        await api.post(`/store/carts/${cart}/shipping-methods`, method, caller)
        await payInCash(api, cart, caller)

        const refused = await api.post(`/store/carts/${cart}/complete`, {}, caller)

        expect(said([refused])).toEqual([[400, "This bag needs a complete delivery address."]])
        const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
        const { data: orders } = await query.graph({ entity: "order", fields: ["id"] })
        expect(orders).toEqual([])
      })
    })

    describe("a NUL character", () => {
      it("is answered 400 anywhere in a store request, where Postgres made it a 500", async () => {
        const { cart, caller } = await aCart()

        const answers = [
          await api.post(`/store/carts/${cart}`, { metadata: { note: "a\u0000b" } }, caller),
          await api.post(
            `/store/carts/${cart}`,
            { shipping_address: checkoutAddress({ city: "Kol\u0000kata" }) },
            caller
          ),
          await api.post(`/store/carts/${cart}`, { metadata: { "a\u0000b": "note" } }, caller),
          await api.get("/store/products?q=a%00b", caller),
          await api.get("/store/carts/a%00b", caller),
          await api.post(
            "/auth/customer/emailpass",
            { email: "a\u0000b@example.com", password: "quiet-lantern-river" },
            caller
          ),
        ]

        expect(said(answers)).toEqual(Array(6).fill([400, NUL_REFUSAL]))
      })
    })
  },
})
