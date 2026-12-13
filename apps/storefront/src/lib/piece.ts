import { SLUG_PATTERN, slugify, toPaise, type Paise } from "@artisankatha/shared"
import { z } from "zod"

/** What a page shows for one piece. `photo` is the address of its first photograph, or null. */
export type Piece = Readonly<{ handle: string; title: string; price: Paise; photo: string | null }>

/** A piece's item type, such as Diary: the key a filter writes in an address, and its name. */
export type ItemType = Readonly<{ key: string; label: string }>

/** A piece as the stall holds it: what a card shows, its categories' handles and its item type. */
export type StallPiece = Piece & Readonly<{ categories: readonly string[]; type: ItemType | null }>

/**
 * A piece on its own page: what a card shows, every photograph in the operator's order, the
 * handles of its categories, its description or null, and the variant a bag holds.
 */
export type PieceDetail = Piece &
  Readonly<{
    photos: readonly string[]
    categories: readonly string[]
    description: string | null
    variantId: string
  }>

/** The part of a Store API product that a piece is made from. A read drops every other field. */
export const StoreProduct = z.object({
  handle: z.string(),
  title: z.string(),
  description: z.string().nullish(),
  images: z.array(z.object({ url: z.string(), rank: z.number().nullish() })).nullish(),
  categories: z.array(z.object({ handle: z.string() })).nullish(),
  type: z.object({ value: z.string() }).nullish(),
  variants: z
    .array(
      z.object({
        id: z.string().optional(),
        calculated_price: z.object({ calculated_amount: z.number().nullish() }).nullish(),
      })
    )
    .nullish(),
})

type StoreProduct = z.infer<typeof StoreProduct>

/**
 * How many of a variant the stall can sell now, or null when nothing caps it: Medusa keeps no
 * count of the variant, or sells it past its stock (ADR 0076).
 */
export type Available = number | null

/** The part of a Store API variant that says what the stall can sell of it now. */
export const StoreStock = z.object({
  id: z.string(),
  manage_inventory: z.boolean().nullish(),
  allow_backorder: z.boolean().nullish(),
  inventory_quantity: z.number().nullish(),
})

type StoreStock = z.infer<typeof StoreStock>

/**
 * What the stall can sell of a variant now, by the rule Medusa's cart applies (ADR 0076): it
 * checks only a variant it counts, and lets one that takes backorders go past its stock. Its count
 * is what the locations of the store's sales channel hold, less what orders hold: nought for a
 * variant without a stock level, and below nought when orders hold more than the shelf has.
 * Medusa writes a count on every variant it counts, so an answer without one is a read that lost
 * the field. That count is unknown, never nought, or every piece would read as sold out (ADR 0077).
 */
export function availableOf(variant: Omit<StoreStock, "id">): Available {
  if (!variant.manage_inventory || variant.allow_backorder) return null
  if (variant.inventory_quantity == null) return null
  return Math.max(0, variant.inventory_quantity)
}

/**
 * The most a small batch's count is stated: above it, the stock line says "In stock". The old
 * store keeps it in its business record (ADR-151), which comes in round 3.
 */
const COUNT_STATED_MAX = 5

/** Whether the stock line states a count this size, or says "In stock" in its place. */
export function statesCount(available: number): boolean {
  return available <= COUNT_STATED_MAX
}

/** What stands before the stock line's words: a neem dot, the rani dot of the last few, a ring. */
export type StockMark = "dot" | "last-few" | "ring"

/** The stock line under a piece's price: its mark and its words. */
export type StockLine = Readonly<{ mark: StockMark; lead: string }>

/**
 * The stock line for what the stall can sell of a variant, as the old store writes a small
 * batch's (ADR 0077): the count in digits while five or fewer are left, "In stock" above that,
 * and "Sold out" at none. A variant that nothing caps has no line. Every piece reads as a small
 * batch until the store's own catalogue says which are one of a kind or made to order, slice 28.
 */
export function stockLine(available: Available): StockLine | null {
  if (available === null) return null
  if (available === 0) return { mark: "ring", lead: "Sold out" }
  return statesCount(available)
    ? { mark: "last-few", lead: `${available} left in this batch` }
    : { mark: "dot", lead: "In stock" }
}

/** Whether a text from an address can be a piece's handle: "dhokra-horse". */
export function isHandle(text: string): boolean {
  return SLUG_PATTERN.test(text)
}

/** Turns a product from the Store API into a piece, or null when it has no price. */
export function toPiece(product: StoreProduct): Piece | null {
  const rupees = product.variants?.[0]?.calculated_price?.calculated_amount
  if (rupees == null) return null
  return {
    handle: product.handle,
    title: product.title,
    price: toPaise(rupees),
    photo: photosOf(product.images)[0] ?? null,
  }
}

/** Turns a product into a piece of the stall, or null when it has no price. */
export function toStallPiece(product: StoreProduct): StallPiece | null {
  const piece = toPiece(product)
  if (!piece) return null
  return {
    ...piece,
    categories: (product.categories ?? []).map((category) => category.handle),
    type: itemType(product.type),
  }
}

/**
 * A product's type in Medusa as the piece's item type: its name, and the name made into a key,
 * "Spectacle case" into "spectacle-case". A product without a type has none. So has a type whose
 * name keeps no letter or digit in a key, since no address could ask for it.
 */
function itemType(type: StoreProduct["type"]): ItemType | null {
  if (!type) return null
  const key = slugify(type.value)
  return key === "" ? null : { key, label: type.value }
}

/**
 * The addresses of a piece's photographs in the order the operator gave them in Admin: by rank,
 * the lowest first. Medusa 2.22.7 answers in that order, but its API reference doesn't promise
 * it, so the store sorts anyway.
 */
function photosOf(images: StoreProduct["images"]): string[] {
  return (images ?? []).toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map(({ url }) => url)
}

/** Turns a product into a piece for its own page, or null when it has no price or no variant. */
export function toPieceDetail(product: StoreProduct): PieceDetail | null {
  const piece = toPiece(product)
  const variantId = product.variants?.[0]?.id
  if (!piece || !variantId) return null
  return {
    ...piece,
    photos: photosOf(product.images),
    categories: (product.categories ?? []).map((category) => category.handle),
    description: product.description || null,
    variantId,
  }
}
