import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"

import {
  CACHE_TAGS,
  ProductDetailsV1,
  readTypeMeta,
  skuPrefix,
  type ProductDetailsInput,
  type ShotType,
} from "@artisankatha/shared"
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createProductTypesWorkflow,
  updateProductTypesWorkflow,
  updateProductVariantsWorkflow,
  updateProductsWorkflow,
  uploadFilesWorkflow,
} from "@medusajs/medusa/core-flows"

import { findWarehouseId } from "../lib/warehouse"
import { refreshCatalogue } from "../modules/catalog/load"
import { suggestVariantSkus } from "../modules/catalog/sku"
import { upsertProductDetailsWorkflow } from "../workflows/catalog/upsert-product-details"
import { ITEM_TYPES } from "./item-types"
import { setupStore } from "./setup-store"

// The old store's demo catalogue: 73 pieces in seed/catalogue.json, with the owner's own
// photographs of each in seed/photos (both copied whole from the old repo). The seed takes a
// piece's name, words, price, photographs, category, item type, stock, HS code and parcel, and
// the facts the catalog module's table holds, so each piece passes the publish gate (ADR 0114).
// The place a piece comes from and its GST rate class join its facts with their slices (41, 35),
// and the arrival batches with slice 34. The browser tests browse and buy these pieces.
const SEED = path.join(process.cwd(), "seed")

/** The store's four categories, one level deep, as the old store names them. */
const CATEGORIES = [
  { handle: "textiles", name: "Textiles" },
  { handle: "home-and-living", name: "Home and living" },
  { handle: "jewellery", name: "Jewellery" },
  { handle: "art", name: "Art" },
]

/** One choice of a piece, such as a saree with its blouse piece or without, at its own price and stock. */
type Choice = Readonly<{ value: string; price: number; quantity: number }>

/**
 * The part of a record in catalogue.json that the seed reads. A record has its one price and
 * stock, or an option with a price and a stock for each of its values.
 */
type Record = Readonly<{
  handle: string
  title: string
  description: string
  price?: number
  quantity?: number
  option?: Readonly<{ title: string; variants: readonly Choice[] }>
  category: string
  item_type: string
  hs_code: string
  /** Grams and centimetres, for every variant. */
  parcel: Readonly<{ weight: number; length: number; width: number; height: number }>
  images: readonly Readonly<{ file: string; alt: string; shot_type: ShotType }>[]
  craft_key: NonNullable<Facts["craft_key"]>
  stock_nature: NonNullable<Facts["stock_nature"]>
  dispatch_days?: Readonly<{ min: number; max: number }>
  whats_included: NonNullable<Facts["whats_included"]>
  assorted_note?: string
  materials: NonNullable<Facts["materials"]>
  specs: NonNullable<Facts["specs"]>
  care_text: string
}>

type Facts = ProductDetailsInput

async function readCatalogue(): Promise<Record[]> {
  const text = await readFile(path.join(SEED, "catalogue.json"), "utf8")
  return (JSON.parse(text) as { products: Record[] }).products
}

/** The id of each category by its handle. It makes the ones the store doesn't have yet. */
async function categoryIds(container: MedusaContainer): Promise<Map<string, string>> {
  const have = await container
    .resolve(Modules.PRODUCT)
    .listProductCategories({ handle: CATEGORIES.map(({ handle }) => handle) })
  const missing = CATEGORIES.filter(({ handle }) => !have.some((saved) => saved.handle === handle))
  if (missing.length > 0) {
    const { result } = await createProductCategoriesWorkflow(container).run({
      input: { product_categories: missing.map((category) => ({ ...category, is_active: true })) },
    })
    have.push(...result)
  }
  return new Map(have.map((category) => [category.handle, category.id]))
}

type ItemType = Readonly<{ id: string; sku_code: string }>

/**
 * Each item type by its name, such as "Diary", with its id and SKU code. It makes the types the
 * store doesn't have yet, and gives a type the seed made before SKU codes its code.
 */
async function itemTypes(container: MedusaContainer): Promise<Map<string, ItemType>> {
  // The store has a few types, so the seed reads them all. A type's filter takes one name.
  const have = await container.resolve(Modules.PRODUCT).listProductTypes()
  const missing = ITEM_TYPES.filter(({ value }) => !have.some((saved) => saved.value === value))
  if (missing.length > 0) {
    const { result } = await createProductTypesWorkflow(container).run({
      input: {
        product_types: missing.map(({ value, sku_code }) => ({
          value,
          metadata: { v: 1, sku_code },
        })),
      },
    })
    have.push(...result)
  }
  const types = new Map<string, ItemType>()
  for (const { value, sku_code } of ITEM_TYPES) {
    const saved = have.find((type) => type.value === value)!
    if (!readTypeMeta(saved.metadata)) {
      await updateProductTypesWorkflow(container).run({
        input: { selector: { id: saved.id }, update: { metadata: { v: 1, sku_code } } },
      })
    }
    types.set(value, { id: saved.id, sku_code })
  }
  return types
}

/** A piece's option: the record's own, or one value at the record's price and stock. */
function optionOf(record: Record) {
  return (
    record.option ?? {
      title: "Default",
      variants: [{ value: "Default", price: record.price!, quantity: record.quantity! }],
    }
  )
}

/**
 * A piece's option and its variants, one for each value of its option. Medusa keeps each one's
 * stock, so its cart check refuses more of a piece than the studio has.
 */
function variantsOf(record: Record) {
  const option = optionOf(record)
  return {
    options: [{ title: option.title, values: option.variants.map(({ value }) => value) }],
    // Each variant's rank keeps the record's order: Medusa ranks every new variant 0.
    variants: option.variants.map(({ value, price }, index) => ({
      title: value,
      variant_rank: index,
      options: { [option.title]: value },
      manage_inventory: true,
      ...record.parcel,
      prices: [{ currency_code: "inr", amount: price }],
    })),
  }
}

/** A variant as stock() reads it: its name, and its inventory item's levels. */
type StockedVariant = Readonly<{
  title: string | null
  inventory_items: readonly Readonly<{
    inventory_item_id: string
    inventory: Readonly<{ location_levels: readonly Readonly<{ location_id: string }>[] }> | null
  }>[]
}>

/**
 * Puts each variant's stock at the studio, as the record gives it, where the studio has none yet.
 * Medusa made an inventory item for each variant it keeps stock of. The browser tests' database
 * is empty at each run, so a piece they buy is back in stock the next time. A variant the record
 * doesn't name, such as one the operator added in Admin, is left to Admin.
 */
async function stock(
  container: MedusaContainer,
  record: Record,
  productId: string,
  studioId: string
): Promise<void> {
  const stockOf = new Map(optionOf(record).variants.map(({ value, quantity }) => [value, quantity]))
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: [
      "title",
      "inventory_items.inventory_item_id",
      "inventory_items.inventory.location_levels.location_id",
    ],
    filters: { product_id: productId },
  })
  const levels = (data as unknown as StockedVariant[]).flatMap((variant) => {
    const item = variant.inventory_items[0]
    const quantity = stockOf.get(variant.title ?? "")
    const stocked = item?.inventory?.location_levels.some((level) => level.location_id === studioId)
    return item && quantity !== undefined && !stocked
      ? [
          {
            inventory_item_id: item.inventory_item_id,
            location_id: studioId,
            stocked_quantity: quantity,
          },
        ]
      : []
  })
  if (levels.length === 0) return
  await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: levels } })
}

/** Saves a piece's photographs with Medusa's file provider, which serves them under /static/. */
async function upload(container: MedusaContainer, files: readonly string[]): Promise<string[]> {
  const { result } = await uploadFilesWorkflow(container).run({
    input: {
      files: await Promise.all(
        files.map(async (file) => ({
          filename: file,
          mimeType: "image/webp",
          content: (await readFile(path.join(SEED, "photos", file))).toString("base64"),
          access: "public" as const,
        }))
      ),
    },
  })
  return result.map((saved) => saved.url)
}

/**
 * A record's facts, as the facts workflow saves them, with a note for each photograph in the order
 * the seed uploads them: the owner's own photographs of the piece itself. A photograph past the
 * record's, which only the operator adds, takes the piece's name for its words.
 */
function factsOf(record: Record, imageIds: readonly string[]): Facts {
  return {
    craft_key: record.craft_key,
    whats_included: record.whats_included,
    is_assorted: record.assorted_note !== undefined,
    assorted_note: record.assorted_note ?? null,
    stock_nature: record.stock_nature,
    dispatch_days_min: record.dispatch_days?.min ?? null,
    dispatch_days_max: record.dispatch_days?.max ?? null,
    materials: record.materials,
    specs: record.specs,
    care_text: record.care_text,
    image_notes: imageIds.map((image_id, index) => ({
      image_id,
      alt: record.images[index]?.alt ?? `${record.title}, photo ${index + 1}`,
      shot_type: record.images[index]?.shot_type ?? "full",
      is_actual_piece: true,
      source: "operator_photo" as const,
      licence: "Owner's own photograph",
      credit: null,
    })),
  }
}

/** What the seed reads of a piece it fills in. */
type SavedPiece = Readonly<{
  id: string
  hs_code: string | null
  images: readonly Readonly<{ id: string; rank: number }>[]
  variants: readonly Readonly<{
    id: string
    sku: string | null
    weight: number | null
    variant_rank: number | null
    manage_inventory: boolean
  }>[]
  product_details: Readonly<{ id: string }> | null
}>

/**
 * Fills in what the publish gate needs and a piece lacks, from its record: its HS code, each
 * variant's parcel, its stock, managed and kept at the studio (a piece seeded before 6 December has
 * neither), and, for a piece with no facts, its facts with a SKU for each variant that needs one,
 * through the facts workflow, the path Admin's form takes. A piece the operator gave facts keeps
 * them, and Admin's facts form says what it still needs.
 */
async function fillPiece(
  container: MedusaContainer,
  record: Record,
  type: ItemType,
  studioId: string
) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "hs_code",
      "images.id",
      "images.rank",
      "variants.id",
      "variants.sku",
      "variants.weight",
      "variants.variant_rank",
      "variants.manage_inventory",
      "product_details.id",
    ],
    filters: { handle: record.handle },
  })
  const piece = data[0] as SavedPiece
  if (!piece.hs_code) {
    await updateProductsWorkflow(container).run({
      input: { selector: { id: piece.id }, update: { hs_code: record.hs_code } },
    })
  }
  const unweighed = piece.variants.filter((variant) => variant.weight === null)
  if (unweighed.length > 0) {
    await updateProductVariantsWorkflow(container).run({
      input: { selector: { id: unweighed.map(({ id }) => id) }, update: record.parcel },
    })
  }
  // Medusa gives each variant an inventory item once it manages stock.
  const unmanaged = piece.variants.filter((variant) => !variant.manage_inventory)
  if (unmanaged.length > 0) {
    await updateProductVariantsWorkflow(container).run({
      input: {
        selector: { id: unmanaged.map(({ id }) => id) },
        update: { manage_inventory: true },
      },
    })
  }
  await stock(container, record, piece.id, studioId)
  if (piece.product_details) return
  const images = [...piece.images].sort((a, b) => a.rank - b.rank).map(({ id }) => id)
  const prefix = skuPrefix(record.craft_key, type.sku_code)
  // Numbered in the variants' order, as the piece's page lists them.
  const ranked = [...piece.variants].sort((a, b) => (a.variant_rank ?? 0) - (b.variant_rank ?? 0))
  const skus = prefix ? await suggestVariantSkus(query, prefix, ranked) : []
  await upsertProductDetailsWorkflow(container).run({
    input: {
      product_id: piece.id,
      details: factsOf(record, images),
      variants: skus.map(({ variant_id, sku }) => ({ id: variant_id, sku })),
    },
  })
}

/**
 * Adds each piece that the store doesn't have yet, then fills in what each piece lacks. A second
 * run changes nothing. catalogue.json lists the newest piece first, so the seed adds the pieces
 * from the last, one at a time: each gets a later moment than the one before, and the shop's
 * newest-first order is the catalogue's order. Each SKU is numbered past the ones before it.
 */
async function addPieces(container: MedusaContainer): Promise<void> {
  const records = [...(await readCatalogue())].reverse()
  // Every record's facts and item type are checked before the first write, so a mistake in one
  // stops the run before it has made anything.
  const types = await itemTypes(container)
  const typeOf = (record: Record): ItemType => {
    const type = types.get(record.item_type)
    if (!type)
      throw new Error(`${record.handle}: the item type ${record.item_type} has no SKU code`)
    return type
  }
  for (const record of records) {
    typeOf(record)
    ProductDetailsV1.parse(factsOf(record, []))
  }
  const have = await container
    .resolve(Modules.PRODUCT)
    .listProducts({ handle: records.map(({ handle }) => handle) })
  const missing = records.filter(({ handle }) => !have.some((piece) => piece.handle === handle))
  const categories = await categoryIds(container)
  const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({})
  const [profile] = await container
    .resolve(Modules.FULFILLMENT)
    .listShippingProfiles({ type: "default" })
  // The warehouse whose stock the publish gate checks: the studio setup-store makes.
  const warehouseId = await findWarehouseId(container.resolve(ContainerRegistrationKeys.QUERY))
  if (!warehouseId) throw new Error("setup-store made no warehouse")
  for (const record of missing) {
    const photos = await upload(
      container,
      record.images.map((image) => image.file)
    )
    const { result } = await createProductsWorkflow(container).run({
      input: {
        products: [
          {
            handle: record.handle,
            title: record.title,
            description: record.description,
            status: ProductStatus.PUBLISHED,
            hs_code: record.hs_code,
            thumbnail: photos[0],
            // The photographs in the catalogue's order, which Medusa keeps as each one's rank.
            images: photos.map((url) => ({ url })),
            category_ids: [categories.get(record.category)!],
            type_id: typeOf(record).id,
            shipping_profile_id: profile.id,
            ...variantsOf(record),
            sales_channels: [{ id: channel.id }],
          },
        ],
      },
    })
    await stock(container, record, result[0].id, warehouseId)
  }
  for (const record of records) {
    await fillPiece(container, record, typeOf(record), warehouseId)
  }
  // A facts save forgets the shop's copy and tells the storefront, but a change of stock emits no
  // event the catalogue hears: one more forget, at the end, shows a piece whose stock the run kept.
  await refreshCatalogue(container, [CACHE_TAGS.catalog])
}

/**
 * Sets the store up as setup-store.ts does, and adds the old store's 73 demo pieces.
 * Run: npx medusa exec ./src/scripts/seed-demo.ts [a file for the publishable key]
 */
export default async function seedDemo({ container, args }: ExecArgs): Promise<void> {
  const { publishableKey } = await setupStore(container)
  await addPieces(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (args?.[0]) {
    await writeFile(args[0], publishableKey)
    logger.info(`The storefront's publishable key is in ${args[0]}`)
  } else logger.info(`The storefront's publishable key: ${publishableKey}`)
}
