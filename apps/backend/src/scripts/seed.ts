import path from "node:path"

import {
  ArrivalBatchV1,
  CACHE_TAGS,
  addCalendarDays,
  istDate,
  productDetailsFor,
  readTypeMeta,
  resolveFacts,
  skuPrefix,
  writeStoreMeta,
  type ReadinessVerdict,
} from "@artisankatha/shared"
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createCollectionsWorkflow,
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductTypesWorkflow,
  updateProductTypesWorkflow,
  updateProductVariantsWorkflow,
  updateProductsWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"

import { refuseArguments, refuseOutsideDevelopment, refuseSeed } from "../lib/refusals"
import { storeSwitchesOf } from "../lib/store-switches"
import { findWarehouseId, type Query } from "../lib/warehouse"
import { readListingValues } from "../modules/catalog/listing-values"
import { loadPieces, refreshCatalogue } from "../modules/catalog/load"
import { suggestVariantSkus } from "../modules/catalog/sku"
import {
  readSeedCatalogue,
  seedDetails,
  seedDispatchDays,
  seedFolder,
  seedProductInput,
  seedVariants,
  unsupportedClaims,
  type SeedCatalogue,
  type SeedProduct,
} from "../seed/catalogue"
import { ARRIVAL_BATCHES } from "../seed/data/batches"
import { NATIONAL_HOLIDAYS_2026 } from "../seed/data/holidays"
import { CATEGORIES } from "../seed/data/categories"
import { ITEM_TYPES } from "../seed/data/item-types"
import { checkSeedPhotos, type VerifiedPhotos } from "../seed/photos"
import { printReport } from "../seed/report"
import { upsertProductDetailsWorkflow } from "../workflows/catalog/upsert-product-details"
import { importSeedPieceWorkflow } from "../workflows/seed/import-seed-piece"

// The seed: the old store's 73 pieces from seed/catalogue.json, with the owner's own photographs
// of each in seed/photos/, made as drafts in their four arrival batches, through the workflows
// Admin's paths take, and the national holidays in the store switches. seed-preview.ts then
// publishes the pieces. Each piece gets its photographs, its category, item type, price, stock, HS
// code and parcel, and the facts the catalog module's table holds, so it passes the publish gate
// (ADR 0114). The seed takes no arguments, and the clock that dates a new batch is the one thing
// it reads beyond the folder, so development, the tests and a rehearsal run it alike. A piece whose
// handle the store already has keeps everything it has: the seed fills in only what it lacks, such
// as its batch, its stock or its place, so a second run changes nothing. It never runs in
// production: the env module refuses it before it checks the settings (config/env.ts), and the
// script checks again as it starts.
// The developer sets the store up first, then seeds, then previews:
//
//   npx medusa exec ./src/scripts/setup-store.ts
//   npx medusa exec ./src/scripts/seed.ts
//   npx medusa exec ./src/scripts/seed-preview.ts

export type SeedOptions = Readonly<{
  /** The folder that holds catalogue.json and photos/. */
  folder: string
  /** The run's clock: a new arrival batch's day is counted back from it. */
  now: Date
}>

/**
 * What one run did, by handle in catalogue.json's order: the pieces it made and the ones it kept,
 * what it filled in on a kept piece, and how many photographs it uploaded.
 */
export type SeedRun = Readonly<{
  created: readonly string[]
  preserved: readonly string[]
  filled: readonly Readonly<{ handle: string; filled: readonly string[] }>[]
  uploaded: number
}>

/**
 * Imports the old store's 73 pieces as drafts in their arrival batches, once setup-store has made
 * the store. Run: npx medusa exec ./src/scripts/seed.ts
 */
export default async function seed({ container, args }: ExecArgs): Promise<void> {
  refuseOutsideDevelopment("seed")
  refuseArguments("The seed", "it imports seed/ and nothing else", args)
  await runSeed(container, { folder: seedFolder(), now: new Date() })
}

/** Runs the whole seed with a folder and a clock, so a test can drive it as the script does. */
export async function runSeed(container: MedusaContainer, options: SeedOptions): Promise<SeedRun> {
  // Everything the folder could get wrong refuses before the first write: the catalogue's shape,
  // the photographs and the claims.
  const catalogue = await readSeedCatalogue(path.join(options.folder, "catalogue.json"))
  const photos = await checkSeedPhotos(path.join(options.folder, "photos"), catalogue)
  const claims = unsupportedClaims(catalogue)
  if (claims.length > 0) refuseSeed("seed_catalogue_invalid", claims)

  const run = await importCatalogue(container, catalogue, photos, options.now)
  // A facts save forgets the shop's copy and tells the storefront, but a change of stock or of a
  // piece's batch on a kept piece may not: one more forget, at the end, shows what the run filled.
  await refreshCatalogue(container, [CACHE_TAGS.catalog])

  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Uploaded ${run.uploaded} photographs`)
  await printReport(await report(container, catalogue, run))
  return run
}

type ItemType = Readonly<{ id: string; sku_code: string }>

/** What every piece is made with: the ids the seed looks up once. */
type Lookups = Readonly<{
  channelId: string
  warehouseId: string
  shippingProfileId: string
  types: ReadonlyMap<string, ItemType>
  categories: ReadonlyMap<string, string>
  batches: ReadonlyMap<string, string>
}>

/** Makes the pieces the store doesn't have yet, then fills in what each kept piece lacks. */
async function importCatalogue(
  container: MedusaContainer,
  catalogue: SeedCatalogue,
  photos: VerifiedPhotos,
  now: Date
): Promise<SeedRun> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const lookups: Lookups = {
    ...(await readFoundation(query)),
    types: await itemTypes(container),
    categories: await categoryIds(container),
    batches: await batchIds(container, now),
  }
  await ensureHolidays(container)

  const handles = catalogue.products.map((product) => product.handle)
  const { data } = await query.graph({
    entity: "product",
    fields: ["handle"],
    filters: { handle: handles },
  })
  const present = new Set((data as { handle: string }[]).map((row) => row.handle))
  const missing = catalogue.products.filter((product) => !present.has(product.handle))
  const kept = catalogue.products.filter((product) => present.has(product.handle))

  const skus = await newSkus(query, missing, lookups.types)
  let uploaded = 0
  // catalogue.json lists the newest piece first, so the seed makes the pieces from the last, one
  // at a time: each gets a later moment than the one before, and within a batch the shop's
  // newest-first order is the catalogue's order.
  for (const product of [...missing].reverse()) {
    uploaded += await importPiece(container, product, photos, lookups, skus.get(product.handle))
  }
  const filled: { handle: string; filled: string[] }[] = []
  for (const product of kept) {
    const what = await fillPiece(container, product, lookups)
    if (what.length > 0) filled.push({ handle: product.handle, filled: what })
  }
  return {
    created: missing.map((product) => product.handle),
    preserved: kept.map((product) => product.handle),
    filled,
    uploaded,
  }
}

/**
 * What setup-store makes and every piece needs: the storefront's sales channel, the warehouse and
 * the default shipping profile.
 */
async function readFoundation(
  query: Query
): Promise<Pick<Lookups, "channelId" | "warehouseId" | "shippingProfileId">> {
  const [{ data: stores }, { data: profiles }, warehouseId] = await Promise.all([
    query.graph({ entity: "store", fields: ["default_sales_channel_id"] }),
    query.graph({ entity: "shipping_profile", fields: ["id"], filters: { type: "default" } }),
    findWarehouseId(query),
  ])
  const [store] = stores as { default_sales_channel_id: string | null }[]
  const [profile] = profiles as { id: string }[]
  if (!store?.default_sales_channel_id || !warehouseId || !profile) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "The store has no storefront sales channel, warehouse or shipping profile yet: run setup-store first (npx medusa exec ./src/scripts/setup-store.ts)"
    )
  }
  return {
    channelId: store.default_sales_channel_id,
    warehouseId,
    shippingProfileId: profile.id,
  }
}

/** The 2026 national holidays, written while the store switches hold none. */
async function ensureHolidays(container: MedusaContainer): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: stores } = await query.graph({ entity: "store", fields: ["id", "metadata"] })
  const [store] = stores
  const switches = storeSwitchesOf(store?.metadata, "script")
  if (!store || switches.dispatch_holidays.length > 0) return
  const metadata = writeStoreMeta({ ...switches, dispatch_holidays: [...NATIONAL_HOLIDAYS_2026] })
  await updateStoresWorkflow(container).run({
    input: { selector: { id: store.id }, update: { metadata } },
  })
}

/**
 * Each item type by its name, such as "Diary", with its id and SKU code. It makes the types the
 * store doesn't have yet, gives a type made before SKU codes its code, and one made before plurals
 * its plural. A plural the operator wrote stays, and so does whatever else the metadata holds.
 */
async function itemTypes(container: MedusaContainer): Promise<Map<string, ItemType>> {
  // The store has a few types, so the seed reads them all. A type's filter takes one name.
  const have = await container.resolve(Modules.PRODUCT).listProductTypes()
  const missing = ITEM_TYPES.filter(({ value }) => !have.some((saved) => saved.value === value))
  if (missing.length > 0) {
    const { result } = await createProductTypesWorkflow(container).run({
      input: {
        product_types: missing.map(({ value, sku_code, plural }) => ({
          value,
          metadata: { v: 1, sku_code, plural },
        })),
      },
    })
    have.push(...result)
  }
  const types = new Map<string, ItemType>()
  for (const { value, sku_code, plural } of ITEM_TYPES) {
    const saved = have.find((type) => type.value === value)!
    const meta = readTypeMeta(saved.metadata)
    if (!meta?.plural) {
      // Medusa adds these to whatever else the metadata holds.
      const metadata = { v: 1, sku_code: meta?.sku_code ?? sku_code, plural }
      await updateProductTypesWorkflow(container).run({
        input: { selector: { id: saved.id }, update: { metadata } },
      })
    }
    types.set(value, { id: saved.id, sku_code })
  }
  return types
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

/**
 * The id of each arrival batch by its handle. It makes the ones the store doesn't have yet, each
 * dated back from the run's day in IST. A batch made before keeps the day it was given.
 */
async function batchIds(container: MedusaContainer, now: Date): Promise<Map<string, string>> {
  const have = await container
    .resolve(Modules.PRODUCT)
    .listProductCollections({ handle: ARRIVAL_BATCHES.map(({ handle }) => handle) })
  const missing = ARRIVAL_BATCHES.filter(
    ({ handle }) => !have.some((saved) => saved.handle === handle)
  )
  if (missing.length > 0) {
    const today = istDate(now)
    const { result } = await createCollectionsWorkflow(container).run({
      input: {
        collections: missing.map((batch) => ({
          title: batch.title,
          handle: batch.handle,
          metadata: ArrivalBatchV1.parse({
            v: 1,
            arrived_on: addCalendarDays(today, -batch.days_before_run),
          }),
        })),
      },
    })
    have.push(...result)
  }
  return new Map(have.map((collection) => [collection.handle, collection.id]))
}

/**
 * The new pieces' SKUs, each by its variant's title, by handle: for each prefix, numbered in
 * catalogue.json's order past every live SKU, as Admin's facts form suggests them. The seed makes
 * the pieces from the last, so it works out their SKUs first, all at once. A piece with no prefix
 * gets none, and the gate names it.
 */
async function newSkus(
  query: Query,
  products: readonly SeedProduct[],
  types: ReadonlyMap<string, ItemType>
): Promise<Map<string, Record<string, string>>> {
  const key = (handle: string, index: number) => `${handle}/${index}`
  const byPrefix = new Map<string, { id: string; sku: null }[]>()
  for (const product of products) {
    const prefix = skuPrefix(product.craft_key, types.get(product.item_type)?.sku_code ?? null)
    if (!prefix) continue
    const variants = byPrefix.get(prefix) ?? []
    seedVariants(product).forEach((_, index) => {
      variants.push({ id: key(product.handle, index), sku: null })
    })
    byPrefix.set(prefix, variants)
  }
  const suggested = new Map<string, string>()
  for (const [prefix, variants] of byPrefix) {
    for (const { variant_id, sku } of await suggestVariantSkus(query, prefix, variants)) {
      suggested.set(variant_id, sku)
    }
  }
  return new Map(
    products.map((product) => [
      product.handle,
      Object.fromEntries(
        seedVariants(product).flatMap((variant, index) => {
          const sku = suggested.get(key(product.handle, index))
          return sku ? [[variant.title, sku]] : []
        })
      ),
    ])
  )
}

/**
 * Makes one new piece as a draft through the import workflow, with the photographs exactly as the
 * check read them, and returns how many it uploaded.
 */
async function importPiece(
  container: MedusaContainer,
  product: SeedProduct,
  photos: VerifiedPhotos,
  lookups: Lookups,
  skus: Record<string, string> = {}
): Promise<number> {
  const type = lookups.types.get(product.item_type)
  const category = lookups.categories.get(product.category)
  if (!type || !category) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `The item type ${product.item_type} or the category ${product.category} is missing`
    )
  }
  const files = product.images.map((image) => {
    const bytes = photos.get(image.file)
    if (!bytes) refuseSeed("seed_photo_mismatch", [`${image.file}: not verified`])
    return {
      filename: image.file,
      mimeType: "image/webp",
      content: bytes.toString("base64"),
      access: "public" as const,
    }
  })
  const variants = seedVariants(product)
  const { result } = await importSeedPieceWorkflow(container).run({
    input: {
      files,
      product: seedProductInput(product, {
        status: "draft",
        type_id: type.id,
        category_id: category,
        collection_id: product.batch ? lookups.batches.get(product.batch) : undefined,
        shipping_profile_id: lookups.shippingProfileId,
        sales_channel_id: lookups.channelId,
      }),
      location_id: lookups.warehouseId,
      quantities: Object.fromEntries(variants.map((variant) => [variant.title, variant.quantity])),
      // The image ids are the workflow's to set, once the images exist.
      details: seedDetails(
        product,
        product.images.map((image) => image.file)
      ),
      skus,
    },
  })
  return result.uploaded
}

/** What the seed reads of a piece it keeps. */
type SavedPiece = Readonly<{
  id: string
  hs_code: string | null
  type_id: string | null
  collection_id: string | null
  categories: readonly Readonly<{ id: string }>[]
  images: readonly Readonly<{ id: string; rank: number }>[]
  variants: readonly Readonly<{
    id: string
    sku: string | null
    weight: number | null
    variant_rank: number | null
    manage_inventory: boolean
  }>[]
  /** The saved row, every column of it: productDetailsFor reads the facts out of it. */
  product_details: Readonly<Record<string, unknown>> | null
}>

/**
 * Fills in what a kept piece lacks, from its record: its HS code, its item type and its category
 * when it has none, its arrival batch when it is in no collection, each variant's parcel, its
 * stock, managed and kept at the warehouse (a piece whose variants Medusa doesn't count has
 * neither), and, for a piece with no facts, its facts with a SKU for each variant that needs one,
 * through the facts workflow, the path Admin's form takes. A piece whose facts name no place, no
 * days before dispatch or no GST class gets its record's beside the facts it has. A piece the
 * operator gave facts or put in a collection keeps them. Returns what it filled in.
 */
async function fillPiece(
  container: MedusaContainer,
  product: SeedProduct,
  lookups: Lookups
): Promise<string[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "hs_code",
      "type_id",
      "collection_id",
      "categories.id",
      "images.id",
      "images.rank",
      "variants.id",
      "variants.sku",
      "variants.weight",
      "variants.variant_rank",
      "variants.manage_inventory",
      "product_details.*",
    ],
    filters: { handle: product.handle },
  })
  const piece = data[0] as SavedPiece
  const filled: string[] = []
  const batchId = product.batch ? lookups.batches.get(product.batch) : undefined
  const typeId = lookups.types.get(product.item_type)?.id
  const categoryId = lookups.categories.get(product.category)
  const update = {
    ...(piece.hs_code ? {} : { hs_code: product.hs_code }),
    ...(piece.type_id || !typeId ? {} : { type_id: typeId }),
    ...(piece.categories.length > 0 || !categoryId ? {} : { category_ids: [categoryId] }),
    ...(piece.collection_id || !batchId ? {} : { collection_id: batchId }),
  }
  if (Object.keys(update).length > 0) {
    await updateProductsWorkflow(container).run({
      input: { selector: { id: piece.id }, update },
    })
    if (update.hs_code) filled.push("HS code")
    if (update.type_id) filled.push("item type")
    if (update.category_ids) filled.push("category")
    if (update.collection_id) filled.push("arrival batch")
  }
  const unweighed = piece.variants.filter((variant) => variant.weight === null)
  if (unweighed.length > 0) {
    await updateProductVariantsWorkflow(container).run({
      input: { selector: { id: unweighed.map(({ id }) => id) }, update: product.parcel },
    })
    filled.push("parcel")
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
    filled.push("stock management")
  }
  if (await stock(container, product, piece.id, lookups.warehouseId)) {
    filled.push("stock at the warehouse")
  }
  if (piece.product_details) {
    // The operator may have given the piece a value of the store's own (ADR 0122).
    const values = await readListingValues(query)
    const facts = productDetailsFor(values).parse(piece.product_details)
    // The place goes in whole or not at all: the record's district may lie in another state than
    // the one the operator typed. So do the days before dispatch, and never a ready piece's into
    // one the operator made to order.
    const placed = facts.state_code || facts.district || facts.cluster
    const dated = facts.dispatch_days_min !== null || facts.dispatch_days_max !== null
    const nature = resolveFacts(facts, values).stock_nature?.behaves_as
    const sameLead = (nature === "made_to_order") === (product.stock_nature === "made_to_order")
    const { state_code, district, gst_rate_class } = product
    const missing = {
      ...(placed ? {} : { state_code, district }),
      ...(dated || !sameLead ? {} : seedDispatchDays(product)),
      ...(facts.gst_rate_class ? {} : { gst_rate_class }),
    }
    if (Object.keys(missing).length > 0) {
      // A save replaces the facts, so what is missing goes in beside every fact the piece has.
      await upsertProductDetailsWorkflow(container).run({
        input: { product_id: piece.id, details: { ...facts, ...missing } },
      })
      if (missing.district) filled.push("place")
      if (missing.dispatch_days_max !== undefined) filled.push("dispatch days")
      if (missing.gst_rate_class) filled.push("GST rate class")
    }
    return filled
  }
  const images = [...piece.images].sort((a, b) => a.rank - b.rank).map(({ id }) => id)
  const prefix = skuPrefix(
    product.craft_key,
    lookups.types.get(product.item_type)?.sku_code ?? null
  )
  // Numbered in the variants' order, as the piece's page lists them.
  const ranked = [...piece.variants].sort((a, b) => (a.variant_rank ?? 0) - (b.variant_rank ?? 0))
  const skus = prefix ? await suggestVariantSkus(query, prefix, ranked) : []
  await upsertProductDetailsWorkflow(container).run({
    input: {
      product_id: piece.id,
      details: seedDetails(product, images),
      variants: skus.map(({ variant_id, sku }) => ({ id: variant_id, sku })),
    },
  })
  filled.push("facts and SKUs")
  return filled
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
 * Puts each variant's stock at the warehouse, as the record gives it, where the warehouse has none
 * yet, and says whether it put any. Medusa made an inventory item for each variant it keeps stock
 * of. A variant the record doesn't name, such as one the operator added in Admin, is left to Admin.
 */
async function stock(
  container: MedusaContainer,
  product: SeedProduct,
  productId: string,
  warehouseId: string
): Promise<boolean> {
  const stockOf = new Map(seedVariants(product).map(({ title, quantity }) => [title, quantity]))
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
    const stocked = item?.inventory?.location_levels.some(
      (level) => level.location_id === warehouseId
    )
    return item && quantity !== undefined && !stocked
      ? [
          {
            inventory_item_id: item.inventory_item_id,
            location_id: warehouseId,
            stocked_quantity: quantity,
          },
        ]
      : []
  })
  if (levels.length === 0) return false
  await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: levels } })
  return true
}

/**
 * The run's report: what it made, kept and filled in, the photographs it uploaded, and the publish
 * gate's verdict on every seeded piece, as Admin's facts panel shows it.
 */
async function report(
  container: MedusaContainer,
  catalogue: SeedCatalogue,
  run: SeedRun
): Promise<string> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id"],
    filters: { handle: catalogue.products.map((product) => product.handle) },
  })
  const pieces = await loadPieces(
    query,
    (data as { id: string }[]).map((row) => row.id)
  )
  const count = (verdict: ReadinessVerdict) =>
    pieces.filter((piece) => piece.readiness.verdict === verdict).length
  return [
    "Seed (development and test only)",
    `  Products created in this run: ${run.created.length}; preserved: ${run.preserved.length}`,
    `  Preserved products filled in: ${run.filled.length}`,
    ...run.filled.map(({ handle, filled }) => `    ${handle}: ${filled.join(", ")}`),
    `  Photographs uploaded in this run: ${run.uploaded}`,
    `  The publish gate on the ${pieces.length} seeded products: ${count("shown")} shown on the store, ${count("ready_to_publish")} ready to publish, ${count("not_ready")} not ready, ${count("published_but_hidden")} published but hidden`,
    "  seed-preview.ts publishes the drafts.",
  ].join("\n")
}
