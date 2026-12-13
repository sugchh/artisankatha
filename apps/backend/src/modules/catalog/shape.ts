import { logger } from "@medusajs/framework/logger"
import {
  ProductDetailsV1,
  availabilityStateOf,
  isProductHandle,
  sellableCount,
  slugify,
  toPaise,
  type CatalogCardDTO,
  type StockNature,
} from "@artisankatha/shared"

import { iso } from "../../lib/dates"

// One product row from Query, shaped into the piece a listing shows, or into nothing when the
// storefront may not show it. The catalogue route reads every product once and filters, sorts and
// counts over these pieces (resolver.ts), so each rule about what a card says lives here, once.

/** Everything the shaper reads of a product, as Query names it. */
export const PIECE_FIELDS = [
  "id",
  "handle",
  "title",
  "created_at",
  "updated_at",
  "type.value",
  "categories.handle",
  "categories.rank",
  "categories.is_active",
  "categories.is_internal",
  "images.url",
  "images.rank",
  "sales_channels.id",
  "product_details.*",
  "variants.id",
  "variants.manage_inventory",
  "variants.allow_backorder",
  "variants.calculated_price.*",
] as const

type Ranked = Readonly<{ rank?: number | null }>

/** A product row as Query answers PIECE_FIELDS. Query's dates may be a Date or a string. */
export type ProductRow = Readonly<{
  id: string
  handle: string
  title: string
  created_at: Date | string
  updated_at: Date | string
  type?: Readonly<{ value: string }> | null
  categories?: readonly (
    (Ranked & Readonly<{ handle: string; is_active: boolean; is_internal: boolean }>) | null
  )[]
  images?: readonly ((Ranked & Readonly<{ url: string }>) | null)[] | null
  sales_channels?: readonly (Readonly<{ id: string }> | null)[] | null
  product_details?: (Readonly<Record<string, unknown>> & { updated_at: Date | string }) | null
  variants?: readonly (Readonly<{
    id: string
    manage_inventory?: boolean | null
    allow_backorder?: boolean | null
    calculated_price?: Readonly<{ calculated_amount?: number | null }> | null
  }> | null)[]
}>

type Variant = NonNullable<NonNullable<ProductRow["variants"]>[number]>

/**
 * What the shaper needs beyond the row: the storefront's sales channel, and how many of each
 * variant the stall holds there, as Medusa's getVariantAvailability counts them (load.ts).
 */
export type CatalogContext = Readonly<{
  storefront_sales_channel_id: string
  stock: Readonly<Record<string, number | null>>
}>

/** A piece the storefront may show: its card, and what the resolver scopes, filters and sorts by. */
export type ShownPiece = Readonly<{
  card: CatalogCardDTO
  /** When Medusa saved the piece, ISO 8601 to the millisecond, so it sorts as text. */
  created_at: string
  /** The piece's item type: its name made into a key, and its name. None without a type. */
  type: Readonly<{ key: string; label: string }> | null
  /** The handles of the piece's public categories, in Admin's order. */
  categories: readonly string[]
}>

/**
 * Until the store records each piece's stock nature (the facts form, slice 31), a piece reads as
 * one of a small batch, as the storefront's stock line reads it (ADR 0077).
 */
const UNRECORDED_STOCK_NATURE: StockNature = "small_batch"

/**
 * The piece's facts: its row, read back through the shared schema, or the defaults every piece
 * starts with when it has no row yet. The publish gate (slice 32) will hide a piece without one.
 * A row the schema refuses reads as the defaults too, with a warning that names the piece, so one
 * odd row never fails every listing.
 */
function factsOf(row: ProductRow) {
  if (!row.product_details) return ProductDetailsV1.parse({})
  const parsed = ProductDetailsV1.safeParse(row.product_details)
  if (parsed.success) return parsed.data
  logger.warn(`catalog facts of ${row.handle} refused: ${parsed.error.message}`)
  return ProductDetailsV1.parse({})
}

/** The lowest-ranked photograph, the one Admin shows first. */
function firstImageOf(row: ProductRow) {
  return (row.images ?? [])
    .filter((image) => image !== null)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0]
}

/** The handles of the categories a shopper may browse: active and not internal, in Admin's order. */
function shownCategoriesOf(row: ProductRow): string[] {
  return (row.categories ?? [])
    .filter((category) => category !== null)
    .filter((category) => category.is_active && !category.is_internal)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map((category) => category.handle)
}

/**
 * How many of the piece the stall can sell now, the sum over its variants, or null when any of
 * them can always be sold: a piece with such a variant states no count.
 */
function availableOf(variants: readonly Variant[], context: CatalogContext): number | null {
  const counts = variants.map((variant) => sellableCount(variant, context.stock[variant.id]))
  if (!counts.every((count) => count !== null)) return null
  return counts.reduce((sum, count) => sum + count, 0)
}

/**
 * The piece a product row shows, or null when the storefront may not show it: the product is
 * outside the storefront's sales channel, no variant has a price in the store's region, or its
 * handle is one the store's addresses refuse, so its page could never open. Medusa takes a handle
 * in any script and of any length; the store takes the old store's rule, 100 characters at most
 * (ADR 0110).
 */
export function toShownPiece(row: ProductRow, context: CatalogContext): ShownPiece | null {
  if (!isProductHandle(row.handle)) return null
  const inChannel = (row.sales_channels ?? []).some(
    (channel) => channel?.id === context.storefront_sales_channel_id
  )
  if (!inChannel) return null
  const variants = (row.variants ?? []).filter((variant) => variant !== null)
  const prices = variants.flatMap(({ calculated_price }) =>
    calculated_price?.calculated_amount == null ? [] : [toPaise(calculated_price.calculated_amount)]
  )
  if (prices.length === 0) return null

  const facts = factsOf(row)
  const stockNature = facts.stock_nature ?? UNRECORDED_STOCK_NATURE
  const available = availableOf(variants, context)
  const image = firstImageOf(row)
  const typeKey = row.type ? slugify(row.type.value) : ""
  // A piece's page changes when the operator edits the product or saves its facts, so the card
  // carries the later of the two saves: the sitemap's date for the page.
  const updatedAt = [row.updated_at, row.product_details?.updated_at ?? row.updated_at]
    .map(iso)
    .reduce((later, save) => (save > later ? save : later))

  return {
    card: {
      id: row.id,
      handle: row.handle,
      title: row.title,
      image: image ? { url: image.url, alt: row.title } : null,
      // The lowest price of the piece's variants, which the card shows as "from".
      price_paise: prices.reduce((low, price) => (price < low ? price : low)),
      stock_nature: stockNature,
      availability: availabilityStateOf({ available, stock_nature: stockNature }),
      available_quantity: available,
      updated_at: updatedAt,
    },
    created_at: iso(row.created_at),
    // A type whose name keeps no letter or digit makes no key an address could ask for.
    type: row.type && typeKey !== "" ? { key: typeKey, label: row.type.value } : null,
    categories: shownCategoriesOf(row),
  }
}
