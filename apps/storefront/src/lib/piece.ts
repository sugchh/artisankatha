import {
  isProductHandle,
  sellableCount,
  type CatalogProductDTO,
  type Paise,
  type StockNature,
} from "@artisankatha/shared"
import { z } from "zod"

/** What a page shows for one piece. `photo` is the address of its first photograph, or null. */
export type Piece = Readonly<{ handle: string; title: string; price: Paise; photo: string | null }>

/** What the bag reads of a piece's facts: how it is stocked, its days, and its cash and returns. */
export type PieceFacts = Pick<
  CatalogProductDTO["facts"],
  "stock_nature" | "dispatch_days_min" | "dispatch_days_max" | "cod_eligible" | "returnable"
>

/**
 * Whether a piece is made once a shopper orders it: it takes no cash and no returns, goes in one at
 * a time, and its dispatch line gives its days in place of a stock line. The one place the store
 * reads this off a stock nature.
 */
export function isMadeToOrder(nature: StockNature): boolean {
  return nature === "made_to_order"
}

/** One of a piece's variants as the bag reads it: its id, and the option values that name it. */
export type PieceVariant = Pick<CatalogProductDTO["variants"][number], "id" | "options">

/**
 * A piece as the bag, its drawer and a page's metadata read it, from the catalogue's product route
 * (ADR 0114): its name, its first photograph with its own alt text, its description or null, its
 * variants with their options, and the facts the bag reads.
 */
export type PieceDetail = Readonly<{
  handle: string
  title: string
  photo: Readonly<{ url: string; alt: string }> | null
  description: string | null
  /** Its variants, in Admin's order. A bag line of a variant the piece no longer has has gone. */
  variants: readonly PieceVariant[]
  facts: PieceFacts
}>

/** Turns the product route's answer into a piece. */
export function toPieceDetail({ product, variants, facts }: CatalogProductDTO): PieceDetail {
  const [first] = product.images
  return {
    handle: product.handle,
    title: product.title,
    photo: first ? { url: first.url, alt: first.alt } : null,
    description: product.description || null,
    variants: variants.map(({ id, options }) => ({ id, options })),
    facts,
  }
}

/**
 * How many of a variant the stall can sell now, or null when nothing caps it: Medusa keeps no
 * count of the variant, or sells it past its stock (ADR 0076).
 */
export type Available = number | null

/**
 * What the stall can sell of each variant now, by its id, read at each request (readAvailable,
 * readStock): a count, or null when nothing caps it. A variant missing from it has no count read.
 */
export type LiveStock = ReadonlyMap<string, Available>

/** The part of a Store API variant that says what the stall can sell of it now. */
export const StoreStock = z.object({
  id: z.string(),
  manage_inventory: z.boolean().nullish(),
  allow_backorder: z.boolean().nullish(),
  inventory_quantity: z.number().nullish(),
})

type StoreStock = z.infer<typeof StoreStock>

/**
 * What the stall can sell of a variant now, by the one rule both apps read stock by (the shared
 * sellableCount, ADR 0076, ADR 0110). Medusa's count is what the locations of the store's sales
 * channel hold, less what orders hold: nought for a variant without a stock level, and below
 * nought when orders hold more than the shelf has.
 */
export function availableOf(variant: Omit<StoreStock, "id">): Available {
  return sellableCount(variant, variant.inventory_quantity)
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

/**
 * What stands before the stock line's words: a neem dot, the rani dot of the last few, a ring, or
 * the house of a one-of-a-kind piece that has sold.
 */
export type StockMark = "dot" | "last-few" | "ring" | "home"

/** The stock line under a piece's price: its mark, its words in 700, and what follows them. */
export type StockLine = Readonly<{ mark: StockMark; lead: string; rest: string | null }>

/**
 * The stock line for what the stall can sell of a variant, by the piece's stock nature: a
 * one-of-a-kind piece is the one in the photographs, or has found a home once sold; a small batch
 * states its count in digits while five or fewer are left, "In stock" above that, and "Sold out"
 * at none (ADR 0077); a made-to-order piece has none, since its dispatch line says it all. A
 * variant that nothing caps has no line.
 */
export function stockLine(available: Available, stockNature: StockNature): StockLine | null {
  if (available === null) return null
  if (available === 0) {
    return stockNature === "one_of_a_kind"
      ? { mark: "home", lead: "This piece has found a home", rest: null }
      : { mark: "ring", lead: "Sold out", rest: null }
  }
  if (isMadeToOrder(stockNature)) return null
  if (stockNature === "one_of_a_kind") {
    return {
      mark: "dot",
      lead: "One of a kind.",
      rest: "The piece in the photos is the one you get.",
    }
  }
  return statesCount(available)
    ? { mark: "last-few", lead: `${available} left in this batch`, rest: null }
    : { mark: "dot", lead: "In stock", rest: null }
}

/**
 * Whether a text from an address can be a piece's handle: "dhokra-horse", 100 characters at most,
 * the shared rule. A text that can't be one costs no read and makes no cache entry.
 */
export function isHandle(text: string): boolean {
  return isProductHandle(text)
}
