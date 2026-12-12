import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"

import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createProductTypesWorkflow,
  uploadFilesWorkflow,
} from "@medusajs/medusa/core-flows"

import { setupStore } from "./setup-store"

// The old store's demo catalogue: 73 pieces in seed/catalogue.json, with the owner's own
// photographs of each in seed/photos (both copied whole from the old repo). The seed takes a
// piece's name, words, price, photographs, category, item type and stock. The rest of a record,
// such as its craft and district, is a piece's facts, which the seed writes once the catalog
// module's table holds them (slice 34). The browser tests browse and buy these pieces.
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
  images: readonly Readonly<{ file: string }>[]
}>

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

/** The id of each item type by its name, such as "Diary". It makes the ones the store doesn't have yet. */
async function typeIds(container: MedusaContainer, names: string[]): Promise<Map<string, string>> {
  // The store has a few types, so the seed reads them all. A type's filter takes one name.
  const have = await container.resolve(Modules.PRODUCT).listProductTypes()
  const missing = names.filter((name) => !have.some((saved) => saved.value === name))
  if (missing.length > 0) {
    const { result } = await createProductTypesWorkflow(container).run({
      input: { product_types: missing.map((value) => ({ value })) },
    })
    have.push(...result)
  }
  return new Map(have.map((type) => [type.value, type.id]))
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
    variants: option.variants.map(({ value, price }) => ({
      title: value,
      options: { [option.title]: value },
      manage_inventory: true,
      prices: [{ currency_code: "inr", amount: price }],
    })),
  }
}

/**
 * Puts each variant's stock at the studio, as the record gives it. Medusa made an inventory item
 * for each variant it keeps stock of. The browser tests' database is empty at each run, so a
 * piece they buy is back in stock the next time.
 */
async function stock(
  container: MedusaContainer,
  record: Record,
  productId: string,
  studioId: string
): Promise<void> {
  const stockOf = new Map(optionOf(record).variants.map(({ value, quantity }) => [value, quantity]))
  const { data: variants } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["title", "inventory_items.inventory_item_id"],
    filters: { product_id: productId },
  })
  await createInventoryLevelsWorkflow(container).run({
    input: {
      inventory_levels: variants.map((variant) => ({
        inventory_item_id: variant.inventory_items![0]!.inventory_item_id,
        location_id: studioId,
        stocked_quantity: stockOf.get(variant.title!)!,
      })),
    },
  })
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
 * Adds each piece that the store doesn't have yet. A second run adds nothing. catalogue.json lists
 * the newest piece first, so the seed adds the pieces from the last, one at a time: each gets a
 * later moment than the one before, and the shop's newest-first order is the catalogue's order.
 */
async function addPieces(container: MedusaContainer): Promise<void> {
  const records = await readCatalogue()
  const have = await container
    .resolve(Modules.PRODUCT)
    .listProducts({ handle: records.map(({ handle }) => handle) })
  const missing = records.filter(({ handle }) => !have.some((piece) => piece.handle === handle))
  if (missing.length === 0) return
  const categories = await categoryIds(container)
  const types = await typeIds(container, [...new Set(missing.map((record) => record.item_type))])
  const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({})
  const [profile] = await container
    .resolve(Modules.FULFILLMENT)
    .listShippingProfiles({ type: "default" })
  // The studio that setup-store makes, where the store keeps its stock.
  const [studio] = await container.resolve(Modules.STOCK_LOCATION).listStockLocations({})
  for (const record of [...missing].reverse()) {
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
            thumbnail: photos[0],
            // The photographs in the catalogue's order, which Medusa keeps as each one's rank.
            images: photos.map((url) => ({ url })),
            category_ids: [categories.get(record.category)!],
            type_id: types.get(record.item_type),
            shipping_profile_id: profile.id,
            ...variantsOf(record),
            sales_channels: [{ id: channel.id }],
          },
        ],
      },
    })
    await stock(container, record, result[0].id, studio.id)
  }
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
