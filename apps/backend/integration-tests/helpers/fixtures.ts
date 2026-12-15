import path from "node:path"

import { readTypeMeta, skuPrefix, type ProductDetails } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import { findWarehouseId } from "../../src/lib/warehouse"
import { suggestVariantSkus } from "../../src/modules/catalog/sku"
import {
  readSeedCatalogue,
  seedDetails,
  seedFolder,
  seedProductInput,
  seedVariants,
  type SeedProduct,
} from "../../src/seed/catalogue"
import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import { stockVariants } from "./catalog"

// The old store's golden fixtures: five test-only products in the states a piece's page, the bag
// and the invoice must draw, each a shape the old live shop sold. They are never seed products, and
// no seeded piece is reshaped into one: buildGoldenFixture starts from a seeded piece's record in
// catalogue.json and builds a new product beside it, with the seed's own product and facts, through
// the workflows the seed and Admin use, reusing that piece's uploaded photographs, marked as not
// the piece itself. Its SKU is the next free one, as Admin's facts form suggests it. A saved fact
// is the owner's word (ADR 0112), so the old fixtures' sources are gone. Built only against a
// seeded, previewed test database.

export type GoldenFixtureOptions = Readonly<{
  /** The seeded piece the fixture starts from: its record and its uploaded photographs. */
  from: string
  handle: string
  title: string
  description: string
  /** The record's values the fixture changes. */
  record?: Partial<
    Pick<
      SeedProduct,
      | "item_type"
      | "price"
      | "quantity"
      | "stock_nature"
      | "dispatch_days"
      | "whats_included"
      | "assorted_note"
      | "materials"
      | "specs"
    >
  >
  /** How it was made, the one fact a record doesn't carry. */
  making_method?: ProductDetails["making_method"]
}>

export type BuiltFixture = Readonly<{ product_id: string; variant_id: string; sku: string }>

/** The five golden shapes, by handle. */
export const GOLDEN_FIXTURES: readonly GoldenFixtureOptions[] = [
  {
    // An assorted design: one fan, chosen by us.
    from: "painted-figural-hand-fan-set",
    handle: "fixture-assorted-hand-fan",
    title: "Painted Hand Fan, Assorted",
    description: "A painted hand fan with figures inside a coloured edge. Designs vary.",
    record: {
      price: 599,
      quantity: 3,
      whats_included: { items: [{ quantity: 1, item: "hand fan" }], excludes: [] },
      assorted_note: "One fan, design chosen by us; the photo shows the range",
    },
  },
  {
    // One of a kind and for sale, of a generic material, with no making method stated.
    from: "black-bead-round-pendant-jewellery-set",
    handle: "fixture-one-of-a-kind-jewellery-set",
    title: "Round Pendant Jewellery Set",
    description: "A necklace with a round openwork pendant and a pair of matching earrings.",
    record: {
      price: 1499,
      quantity: 1,
      stock_nature: "one_of_a_kind",
      whats_included: {
        items: [
          { quantity: 1, item: "necklace" },
          { quantity: 2, item: "earrings" },
        ],
        excludes: [],
      },
      materials: ["metal"],
    },
  },
  {
    // What is not included matters, and the making method is stated.
    from: "ivory-bird-lotus-garden-saree",
    handle: "fixture-saree-with-exclusion",
    title: "Ivory Garden Kantha Saree",
    description: "An ivory saree with a garden panel of birds and lotus flowers.",
    record: {
      price: 7990,
      quantity: 1,
      whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: ["blouse piece"] },
    },
    making_method: "hand_embroidered",
  },
  {
    // Made to order: dispatched in 10 to 15 days, never cash on delivery, never returnable.
    from: "bird-vine-medallion-bedspread",
    handle: "fixture-made-to-order-throw",
    title: "Bird and Vine Throw, Made to Order",
    description: "A throw with a central medallion ringed by borders of birds and vines.",
    record: {
      item_type: "Throw",
      quantity: 3,
      stock_nature: "made_to_order",
      dispatch_days: { min: 10, max: 15 },
      whats_included: { items: [{ quantity: 1, item: "throw" }], excludes: [] },
      specs: [
        { key: "length", value: "150", unit: "cm" },
        { key: "width", value: "125", unit: "cm" },
      ],
    },
  },
  {
    // One of a kind and sold: "This piece has found a home".
    from: "dokra-openwork-turtle",
    handle: "fixture-sold-out-figurine",
    title: "Openwork Turtle Figurine",
    description: "A turtle figurine with an openwork shell of curled scrolls.",
    record: { quantity: 0, stock_nature: "one_of_a_kind" },
  },
]

/** Builds one fixture product, published, beside the seeded catalogue. */
export async function buildGoldenFixture(
  container: MedusaContainer,
  options: GoldenFixtureOptions
): Promise<BuiltFixture> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const catalogue = await readSeedCatalogue(path.join(seedFolder(), "catalogue.json"))
  const base = catalogue.products.find((product) => product.handle === options.from)
  if (!base) throw new Error(`catalogue.json has no piece ${options.from}`)
  const record: SeedProduct = {
    ...base,
    ...options.record,
    handle: options.handle,
    title: options.title,
    description: options.description,
  }

  const warehouseId = await findWarehouseId(query)
  const [{ data: sources }, { data: types }, { data: categories }] = await Promise.all([
    query.graph({
      entity: "product",
      fields: ["images.url", "images.rank", "shipping_profile.id", "sales_channels.id"],
      filters: { handle: options.from },
    }),
    query.graph({
      entity: "product_type",
      fields: ["id", "metadata"],
      filters: { value: record.item_type },
    }),
    query.graph({
      entity: "product_category",
      fields: ["id"],
      filters: { handle: record.category },
    }),
  ])
  const [source] = sources
  const [type] = types
  const [category] = categories
  const channelId = source?.sales_channels?.[0]?.id
  if (!source?.shipping_profile || !channelId || !type || !category || !warehouseId) {
    throw new Error(
      `${options.handle} needs the seeded ${options.from}: run setup-store and the seed`
    )
  }
  // The seeded piece's photographs, in its gallery's order.
  const urls = [...source.images].sort((a, b) => a.rank - b.rank).map((image) => image.url)

  const prefix = skuPrefix(record.craft_key, readTypeMeta(type.metadata)?.sku_code ?? null)
  const [suggestion] = prefix
    ? await suggestVariantSkus(query, prefix, [{ id: record.handle, sku: null }])
    : []
  if (!suggestion) throw new Error(`${options.handle} has no SKU prefix`)

  const { result: products } = await createProductsWorkflow(container).run({
    input: {
      products: [
        {
          ...seedProductInput(record, {
            status: "published",
            type_id: type.id,
            category_id: category.id,
            shipping_profile_id: source.shipping_profile.id,
            sales_channel_id: channelId,
          }),
          images: urls.map((url) => ({ url })),
          thumbnail: urls[0],
        },
      ],
    },
  })
  const [product] = products
  const [variant] = product?.variants ?? []
  if (!product || !variant) throw new Error(`${options.handle} was not created`)

  await stockVariants(container, [variant.id], {
    location_id: warehouseId,
    quantity: seedVariants(record)[0]!.quantity,
  })

  const imageIds = urls.map((url) => {
    const image = product.images.find((candidate) => candidate.url === url)
    if (!image) throw new Error(`${options.handle} has no image ${url}`)
    return image.id
  })
  const facts = seedDetails(record, imageIds)
  await upsertProductDetailsWorkflow(container).run({
    input: {
      product_id: product.id,
      details: {
        ...facts,
        making_method: options.making_method ?? null,
        image_notes: facts.image_notes.map((image) => ({ ...image, is_actual_piece: false })),
      },
      variants: [{ id: variant.id, sku: suggestion.sku }],
    },
  })
  return { product_id: product.id, variant_id: variant.id, sku: suggestion.sku }
}
