import type { ProductDetailsInput } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createCollectionsWorkflow,
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductTypesWorkflow,
  createProductsWorkflow,
  createSalesChannelsWorkflow,
} from "@medusajs/medusa/core-flows"

import { findWarehouseId } from "../../src/lib/warehouse"
import { readProductDetails } from "../../src/modules/catalog/readiness"
import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"

// The catalogue an integration test needs, made through Medusa's own workflows, the paths Admin
// takes: a category, an item type and an arrival batch dated 25 September 2026, then pieces that
// pass the publish gate unless a test breaks one rule on purpose (ADR 0114). Each piece is stocked
// at the studio that setup-store makes, and its facts are saved through the store's own facts
// workflow. setup-store must run first.

// Each piece's measures, as Admin keeps them on a variant: 400 g, 30 × 20 × 5 cm.
const PIECE_MEASURES = { weight: 400, length: 30, width: 20, height: 5 } as const

/** The parcel one piece packs into, as Create shipment's dialog sends it. */
export const PIECE_PARCEL = {
  weight_g: PIECE_MEASURES.weight,
  length_cm: PIECE_MEASURES.length,
  width_cm: PIECE_MEASURES.width,
  height_cm: PIECE_MEASURES.height,
} as const

export type CatalogFixture = Readonly<{
  storefront_channel_id: string
  /** A sales channel that isn't the storefront's, for a piece the storefront may not show. */
  other_channel_id: string
  shipping_profile_id: string
  warehouse_id: string
  category_id: string
  /** Saree, with the SKU code SAR in its metadata. */
  type_id: string
  batch_id: string
}>

/**
 * A piece's variants: one, One size on the option Size, with `sku`; or, as the seed's catalogue
 * gives a piece of several, its one option with a variant for each value, a SKU each, the first
 * the one the piece names.
 */
type PieceVariants =
  | Readonly<{
      /** Null leaves the variant's SKU blank, as a piece entered by hand starts. */
      sku: string | null
      option?: never
    }>
  | Readonly<{
      sku?: never
      option: Readonly<{
        title: string
        variants: readonly Readonly<{ value: string; sku: string }>[]
      }>
    }>

export type PieceOptions = Readonly<{
  handle: string
  title: string
  /** Defaults to the fixture's item type, Saree. */
  type_id?: string
  /** Defaults to the fixture's category, Textiles. */
  category_id?: string
  /** Whole rupees. */
  price: number
  /** Defaults to 5208, the woven cotton fabric of the fixture's sarees. */
  hs_code?: string
  /** Defaults to published. */
  status?: "published" | "draft"
  /** Defaults to the storefront's channel. */
  channel_ids?: readonly string[]
  /** Each variant's stock at the studio. Defaults to 3. */
  stocked?: number
  /** Changes to the complete facts. Null saves no facts at all. */
  details?: Partial<ProductDetailsInput> | null
}> &
  PieceVariants

export type CreatedPiece = Readonly<{
  product_id: string
  /** The first variant's. */
  variant_id: string
  /** Every variant's, in the option's order. */
  variant_ids: readonly string[]
  image_id: string
  /** The first variant's. */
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
  // The store's warehouse, as the catalogue's load finds it.
  const warehouseId = await findWarehouseId(query)
  if (!warehouseId) throw new Error("setup-store made no studio")
  const [profile] = await container
    .resolve(Modules.FULFILLMENT)
    .listShippingProfiles({ type: "default" })
  if (!profile) throw new Error("setup-store made no shipping profile")

  const { result: channels } = await createSalesChannelsWorkflow(container).run({
    input: { salesChannelsData: [{ name: "Wholesale (not the storefront)" }] },
  })
  const { result: categories } = await createProductCategoriesWorkflow(container).run({
    input: { product_categories: [{ name: "Textiles", handle: "textiles", is_active: true }] },
  })
  const { result: types } = await createProductTypesWorkflow(container).run({
    input: { product_types: [{ value: "Saree", metadata: { v: 1, sku_code: "SAR" } }] },
  })
  const { result: collections } = await createCollectionsWorkflow(container).run({
    input: {
      collections: [
        {
          title: "September 2026",
          handle: "september-2026",
          metadata: { v: 1, arrived_on: "2026-09-25", note: "From Nanoor and Bolpur." },
        },
      ],
    },
  })
  return {
    storefront_channel_id: channelId,
    other_channel_id: channels[0]!.id,
    shipping_profile_id: profile.id,
    warehouse_id: warehouseId,
    category_id: categories[0]!.id,
    type_id: types[0]!.id,
    batch_id: collections[0]!.id,
  }
}

/**
 * The facts of a piece that passes every rule of the gate: a Kantha saree from Birbhum with what
 * it comes with, its material, its size, and the note of its one photograph.
 */
export function completeDetails(imageId: string): ProductDetailsInput {
  return {
    craft_key: "kantha",
    state_code: "in-wb",
    district: "Birbhum",
    whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: ["blouse piece"] },
    stock_nature: "small_batch",
    dispatch_days_min: 1,
    dispatch_days_max: 2,
    cod_eligible: true,
    returnable: true,
    materials: ["cotton"],
    specs: [{ key: "saree_length", value: "5.5", unit: "m" }],
    gst_rate_class: "apparel_threshold",
    image_notes: [
      {
        image_id: imageId,
        alt: "The saree spread out in daylight",
        shot_type: "hero",
        is_actual_piece: true,
        source: "operator_photo",
        licence: "Owner's own photograph",
        credit: null,
      },
    ],
  }
}

/**
 * Stocks each variant at a location, and answers its inventory item, in the variants' order. Medusa
 * made the items with the variants, since each manages its stock.
 */
export async function stockVariants(
  container: MedusaContainer,
  variantIds: readonly string[],
  { location_id, quantity }: Readonly<{ location_id: string; quantity: number }>
): Promise<string[]> {
  const { data: variants } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id", "inventory_items.inventory_item_id"],
    filters: { id: [...variantIds] },
  })
  const inventoryItemIds = variantIds.map((id) => {
    const itemId = variants.find((variant) => variant.id === id)?.inventory_items?.[0]
      ?.inventory_item_id
    if (!itemId) throw new Error(`Medusa made no inventory item for the variant ${id}`)
    return itemId
  })
  await createInventoryLevelsWorkflow(container).run({
    input: {
      inventory_levels: inventoryItemIds.map((inventory_item_id) => ({
        inventory_item_id,
        location_id,
        stocked_quantity: quantity,
      })),
    },
  })
  return inventoryItemIds
}

/**
 * A piece in the fixture's category, item type and batch, each variant stocked at the studio,
 * with its facts saved through the facts workflow.
 */
export async function createPiece(
  container: MedusaContainer,
  fixture: CatalogFixture,
  options: PieceOptions
): Promise<CreatedPiece> {
  const option = options.option ?? {
    title: "Size",
    variants: [{ value: "One size", sku: options.sku ?? null }],
  }
  const { result: products } = await createProductsWorkflow(container).run({
    input: {
      products: [
        {
          title: options.title,
          handle: options.handle,
          status: options.status ?? ProductStatus.PUBLISHED,
          hs_code: options.hs_code ?? "5208",
          type_id: options.type_id ?? fixture.type_id,
          category_ids: [options.category_id ?? fixture.category_id],
          collection_id: fixture.batch_id,
          shipping_profile_id: fixture.shipping_profile_id,
          sales_channels: (options.channel_ids ?? [fixture.storefront_channel_id]).map((id) => ({
            id,
          })),
          images: [{ url: `https://media.example/${options.handle}-1.webp` }],
          options: [{ title: option.title, values: option.variants.map(({ value }) => value) }],
          // Each variant's rank keeps the option's order, as Admin's form and the seed rank them:
          // Medusa ranks every new variant 0, and two made in one millisecond would sort by id.
          variants: option.variants.map(({ value, sku }, index) => ({
            title: value,
            variant_rank: index,
            ...(sku === null ? {} : { sku }),
            options: { [option.title]: value },
            manage_inventory: true,
            allow_backorder: false,
            ...PIECE_MEASURES,
            prices: [{ currency_code: "inr", amount: options.price }],
          })),
        },
      ],
    },
  })
  const product = products[0]!
  const variantIds = option.variants.map(
    ({ value }) => product.variants.find((variant) => variant.title === value)!.id
  )

  const inventoryItemIds = await stockVariants(container, variantIds, {
    location_id: fixture.warehouse_id,
    quantity: options.stocked ?? 3,
  })

  const imageId = product.images![0]!.id
  if (options.details !== null) {
    await upsertProductDetailsWorkflow(container).run({
      input: {
        product_id: product.id,
        details: { ...completeDetails(imageId), ...options.details },
      },
    })
  }

  return {
    product_id: product.id,
    variant_id: variantIds[0]!,
    variant_ids: variantIds,
    image_id: imageId,
    inventory_item_id: inventoryItemIds[0]!,
  }
}

/** A piece's readiness, as Admin's facts form reads it. */
export async function readinessOf(container: MedusaContainer, productId: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  return (await readProductDetails(query, productId))?.readiness
}

/**
 * Runs a check until it passes, for ten seconds at most. Medusa hands a change's event to the
 * subscriber that forgets the catalogue's copy after the change answers, so a check of the
 * catalogue after a change waits for it.
 */
export async function eventually(check: () => Promise<void>): Promise<void> {
  const deadline = Date.now() + 10_000
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
}
