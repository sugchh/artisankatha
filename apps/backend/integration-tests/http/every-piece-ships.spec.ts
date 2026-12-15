import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createProductsWorkflow,
  createShippingProfilesWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import { checkoutSteps, payInCash } from "../helpers/cart"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(120 * 1000)

/** A piece as Admin makes it, on the shipping profile given, or on none. */
function pieceInput(title: string, channel: string, shipping_profile_id?: string) {
  return {
    title,
    status: ProductStatus.PUBLISHED,
    options: [{ title: "Default", values: ["Default"] }],
    variants: [
      {
        title: "Default",
        options: { Default: "Default" },
        manage_inventory: false,
        prices: [{ currency_code: "inr", amount: 1499 }],
      },
    ],
    sales_channels: [{ id: channel }],
    shipping_profile_id,
  }
}

// An order asks Shiprocket about its delivery PIN code: the stand-in answers in the process.
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "every-piece-ships",
  testSuite: ({ api, getContainer }) => {
    const { cartToPayFor, cartOf, complete } = checkoutSteps({ api, getContainer })

    /** The store after setup-store, its storefront's sales channel and its default profile. */
    async function store(container: MedusaContainer) {
      const { key, region } = await cartToPayFor()
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({})
      const fulfillment = container.resolve(Modules.FULFILLMENT)
      const [profile] = await fulfillment.listShippingProfiles({ type: "default" })
      return { key, region, channel: channel!.id, profile: profile!.id }
    }

    /** A new piece made through Medusa's own workflow, as Admin makes it. */
    async function made(container: MedusaContainer, piece: ReturnType<typeof pieceInput>) {
      const { result } = await createProductsWorkflow(container).run({
        input: { products: [piece] },
      })
      return result[0]!
    }

    /** The id of the shipping profile a piece is on, or null for none. */
    async function profileOf(container: MedusaContainer, id: string): Promise<string | null> {
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "product",
        fields: ["shipping_profile.id"],
        filters: { id },
      })
      return data[0]?.shipping_profile?.id ?? null
    }

    describe("a piece", () => {
      it("made with no shipping profile gets the store's default one", async () => {
        const container = getContainer()
        const { channel, profile } = await store(container)

        const piece = await made(container, pieceInput("Dhokra horse", channel))

        expect(await profileOf(container, piece.id)).toBe(profile)
      })

      it("made on a profile of its own stays on it", async () => {
        const container = getContainer()
        const { channel } = await store(container)
        const { result } = await createShippingProfilesWorkflow(container).run({
          input: { data: [{ name: "Heavy pieces", type: "heavy" }] },
        })

        const heavy = result[0]!.id
        const piece = await made(container, pieceInput("Brass urli", channel, heavy))

        expect(await profileOf(container, piece.id)).toBe(heavy)
      })

      it("gets the default profile back when an edit takes its profile away", async () => {
        const container = getContainer()
        const { channel, profile } = await store(container)
        const piece = await made(container, pieceInput("Dhokra horse", channel))

        await updateProductsWorkflow(container).run({
          input: { selector: { id: piece.id }, update: { shipping_profile_id: null } },
        })

        expect(await profileOf(container, piece.id)).toBe(profile)
      })

      it("that needs no delivery is never ordered, as the last line behind the default profile", async () => {
        const container = getContainer()
        const { key, region, channel, profile } = await store(container)
        const piece = await made(container, pieceInput("Dhokra horse", channel))
        // Its GST class, so its cart can be taxed and reach the rule (ADR 0117).
        await upsertProductDetailsWorkflow(container).run({
          input: { product_id: piece.id, details: { gst_rate_class: "flat_18" } },
        })
        // Taken off its profile behind Medusa's back, as a piece made before this rule may be.
        await container.resolve(ContainerRegistrationKeys.LINK).dismiss({
          [Modules.PRODUCT]: { product_id: piece.id },
          [Modules.FULFILLMENT]: { shipping_profile_id: profile },
        })
        const cart = await cartOf(piece.variants[0]!.id, 1, region, key)
        await payInCash(api, cart, key)

        const refused = await complete(cart, key)

        expect(refused.status).toBe(400)
        expect(refused.data.message).toBe("This bag holds a piece that can't be delivered.")
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: orders } = await query.graph({ entity: "order", fields: ["id"] })
        expect(orders).toEqual([])
      })
    })
  },
})
