import { STORE_FIELDS } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"
import { checkoutAddress } from "../helpers/address"
import { payInCash } from "../helpers/cart"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { missingPaths } from "../helpers/fields"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(180_000)

// The STORE_FIELDS contract (ADR 0136): every path the storefront reads through one of Medusa's
// own Store routes comes back when the route is asked for it. The seam is HTTP, with the
// publishable key setup-store makes, against a cart that has every part the paths reach into: an
// account that owns it, one line, a delivery address with its landmark, and a payment session.
// Medusa drops an unlisted path in silence and still answers 200, so a path that stops coming back
// after an upgrade or a missed allowFields registration fails here, not on a shopper's bag. The
// customer's paths need a signed-in account: account-addresses.spec.ts.

// A cash session asks Shiprocket about the delivery PIN code: the stand-in answers in the process.
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "store-fields",
  testSuite: ({ api, getContainer }) => {
    describe("STORE_FIELDS", () => {
      let container: MedusaContainer
      let headers: { headers: Record<string, string> }
      let owner: { headers: Record<string, string> }
      let cartId: string

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        headers = { headers: { "x-publishable-api-key": String(publishableKey) } }

        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })

        // A piece with its details: the cart's delivery address makes the `gst` provider tax the
        // line, which needs the piece's rate class.
        const stole = await createPiece(container, await catalogFixture(container), {
          handle: "kantha-stole-indigo",
          title: "Kantha stole, indigo",
          sku: "KANTHA-SAR-001",
          price: 3200,
        })

        const created = await api.post("/store/carts", { region_id: regions[0].id }, headers)
        cartId = created.data.cart.id
        // The checkout's bag is the signed-in account's, so every call after this carries its
        // token: Medusa answers a cart with a customer to that customer alone.
        owner = { headers: { ...headers.headers, ...(await accountHolder(api, headers.headers)) } }
        await api.post(`/store/carts/${cartId}/customer`, {}, owner)
        await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: stole.variant_id, quantity: 1 },
          owner
        )
        const address = checkoutAddress({
          address_2: "Flat 3",
          metadata: { v: 1, landmark: "Opposite the lake" },
        })
        await api.post(
          `/store/carts/${cartId}`,
          { shipping_address: address, billing_address: address },
          owner
        )
        // The checkout adds the one shipping method once the address is saved, then opens the
        // payment session, so the paths under payment_collection have a row to reach.
        const { data: listing } = await api.get(`/store/shipping-options?cart_id=${cartId}`, owner)
        await api.post(
          `/store/carts/${cartId}/shipping-methods`,
          { option_id: listing.shipping_options[0].id },
          owner
        )
        await payInCash(api, cartId, owner)
      })

      it("answers every listed cart path on the cart routes", async () => {
        const { data } = await api.get(
          `/store/carts/${cartId}?fields=${STORE_FIELDS.carts.join(",")}`,
          owner
        )

        expect(missingPaths(data.cart, STORE_FIELDS.carts)).toEqual([])
        expect(data.cart.items).toHaveLength(1)
        expect(data.cart.items[0]).toMatchObject({
          product_handle: "kantha-stole-indigo",
          quantity: 1,
          unit_price: 3200,
        })
        expect(data.cart.shipping_address.postal_code).toBe("700029")
        expect(data.cart.shipping_address.metadata).toEqual({ v: 1, landmark: "Opposite the lake" })
      })

      it("answers the same paths on a cart mutation, which returns the cart too", async () => {
        const { data } = await api.post(
          `/store/carts/${cartId}?fields=${STORE_FIELDS.carts.join(",")}`,
          { email: "shopper@example.com" },
          owner
        )

        expect(missingPaths(data.cart, STORE_FIELDS.carts)).toEqual([])
      })

      it("answers every listed category path on the category list route, by handle", async () => {
        const { data } = await api.get(
          `/store/product-categories?handle=textiles&fields=${STORE_FIELDS.product_categories.join(",")}`,
          headers
        )

        expect(data.product_categories).toHaveLength(1)
        expect(missingPaths(data.product_categories, STORE_FIELDS.product_categories)).toEqual([])
        expect(data.product_categories[0]).toMatchObject({ name: "Textiles", handle: "textiles" })
      })

      it("answers every listed region path on the region list route, the store's one region", async () => {
        const { data } = await api.get(
          `/store/regions?fields=${STORE_FIELDS.regions.join(",")}`,
          headers
        )

        expect(missingPaths(data.regions, STORE_FIELDS.regions)).toEqual([])
        expect(data.regions).toHaveLength(1)
      })

      it("strips a path outside the contract silently, which is why the list exists", async () => {
        const { status, data } = await api.get(
          `/store/carts/${cartId}?fields=id,items.variant.manage_inventory`,
          owner
        )

        expect(status).toBe(200)
        expect(missingPaths(data.cart, ["items.variant.manage_inventory"])).toEqual([
          "items.variant.manage_inventory",
        ])
      })
    })
  },
})
