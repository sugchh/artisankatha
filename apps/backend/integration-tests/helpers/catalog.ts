import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createCollectionsWorkflow,
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
} from "@medusajs/medusa/core-flows"

// The catalogue an integration test needs, made through Medusa's own workflows, the paths Admin
// takes: a category and a batch, then pieces that the storefront's channel sells, each with its
// stock at the studio that setup-store makes. setup-store must run first. A piece's facts come
// with slice 30.

export type CatalogFixture = Readonly<{
  storefront_channel_id: string
  shipping_profile_id: string
  warehouse_id: string
  category_id: string
  batch_id: string
}>

export type PieceOptions = Readonly<{
  handle: string
  title: string
  sku: string
  /** Whole rupees. */
  price: number
  /** The one variant's stock at the studio. */
  stocked: number
}>

export type CreatedPiece = Readonly<{
  product_id: string
  variant_id: string
  image_id: string
  inventory_item_id: string
}>

export async function catalogFixture(container: MedusaContainer): Promise<CatalogFixture> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["default_sales_channel_id"],
  })
  const channelId = stores[0]?.default_sales_channel_id
  if (!channelId) throw new Error("setup-store has not run")
  const [warehouse] = await container.resolve(Modules.STOCK_LOCATION).listStockLocations({})
  if (!warehouse) throw new Error("setup-store made no studio")
  const [profile] = await container
    .resolve(Modules.FULFILLMENT)
    .listShippingProfiles({ type: "default" })
  if (!profile) throw new Error("setup-store made no shipping profile")

  const { result: categories } = await createProductCategoriesWorkflow(container).run({
    input: { product_categories: [{ name: "Textiles", handle: "textiles", is_active: true }] },
  })
  const { result: collections } = await createCollectionsWorkflow(container).run({
    input: { collections: [{ title: "September 2026", handle: "september-2026" }] },
  })
  return {
    storefront_channel_id: channelId,
    shipping_profile_id: profile.id,
    warehouse_id: warehouse.id,
    category_id: categories[0]!.id,
    batch_id: collections[0]!.id,
  }
}

/** A published piece of one variant, in the fixture's category and batch, stocked at the studio. */
export async function createPiece(
  container: MedusaContainer,
  fixture: CatalogFixture,
  options: PieceOptions
): Promise<CreatedPiece> {
  const { result: products } = await createProductsWorkflow(container).run({
    input: {
      products: [
        {
          title: options.title,
          handle: options.handle,
          status: ProductStatus.PUBLISHED,
          category_ids: [fixture.category_id],
          collection_id: fixture.batch_id,
          shipping_profile_id: fixture.shipping_profile_id,
          sales_channels: [{ id: fixture.storefront_channel_id }],
          images: [{ url: `https://media.example/${options.handle}-1.webp` }],
          options: [{ title: "Size", values: ["One size"] }],
          variants: [
            {
              title: "One size",
              sku: options.sku,
              options: { Size: "One size" },
              manage_inventory: true,
              prices: [{ currency_code: "inr", amount: options.price }],
            },
          ],
        },
      ],
    },
  })
  const product = products[0]!
  const variantId = product.variants[0]!.id

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: ["inventory_items.inventory_item_id"],
    filters: { id: variantId },
  })
  const inventoryItemId = variants[0]?.inventory_items?.[0]?.inventory_item_id
  if (!inventoryItemId) throw new Error(`Medusa made no inventory item for ${options.handle}`)
  await createInventoryLevelsWorkflow(container).run({
    input: {
      inventory_levels: [
        {
          inventory_item_id: inventoryItemId,
          location_id: fixture.warehouse_id,
          stocked_quantity: options.stocked,
        },
      ],
    },
  })

  return {
    product_id: product.id,
    variant_id: variantId,
    image_id: product.images![0]!.id,
    inventory_item_id: inventoryItemId,
  }
}
