import {
  CATALOG_PAGE_SIZE,
  PRICE_BANDS,
  priceBandOf,
  type CatalogSort,
  type ListingState,
} from "@artisankatha/shared"

import type { Piece, StallPiece } from "@/lib/piece"

// A listing as the old store's catalogue answers it, worked out here over the whole stall. The
// names follow the old CatalogQuery and CatalogResult, so when round 3's GET /store/catalog
// answers in the backend, a page that reads a listing changes nothing (ADR 0053). The query holds
// the sort order since lesson 53, and the item type and price filters since lesson 57 (ADR 0061).
// The craft filter comes with the crafts.

/**
 * What a listing asks for. A part left out takes the listing's default: no `category` is the whole
 * stall, no `type` or `price` filters nothing, no `sort` is the newest first, and no `page` is the
 * first.
 */
export type CatalogQuery = Partial<Pick<ListingState, "type" | "price" | "sort" | "page">> &
  Readonly<{
    /** A category's handle: the listing holds only the pieces in it. */
    category?: string
  }>

/** A value a facet offers, and how many pieces ticking it would show. */
export type FacetValue = Readonly<{ key: string; label: string; count: number }>

/** The facets a listing offers, each with its values. The craft facet joins them with the crafts. */
export type CatalogFacets = Readonly<{ type: readonly FacetValue[]; price: readonly FacetValue[] }>

/**
 * One page of a listing: its cards, how many pieces match in all, its page of how many, and its
 * facets with their counts.
 */
export type CatalogResult = Readonly<{
  cards: readonly Piece[]
  total: number
  page: number
  page_size: number
  page_count: number
  facets: CatalogFacets
}>

type Facet = keyof CatalogFacets

/**
 * One definition for each facet: the value a piece holds, which the filter and the counts both
 * read. A piece without an item type holds no value of that facet.
 */
const FACETS: Readonly<
  Record<Facet, (piece: StallPiece) => Readonly<{ key: string; label: string }> | null>
> = {
  type: (piece) => piece.type,
  price: (piece) => priceBandOf(piece.price),
}
const FACET_NAMES = Object.keys(FACETS) as Facet[]

/**
 * Whether a piece passes one facet's filter. With nothing ticked every piece does. With values
 * ticked, a piece passes when it holds one of them: ticks in one facet widen the listing.
 */
function passes(piece: StallPiece, facet: Facet, query: CatalogQuery): boolean {
  const ticked = query[facet] ?? []
  if (ticked.length === 0) return true
  const value = FACETS[facet](piece)
  return value !== null && ticked.includes(value.key)
}

/**
 * A facet's values with their counts. A value counts the pieces it would show under every other
 * facet's filter but not its own, so a ticked value never hides its neighbours' counts. A value
 * that any piece in the listing holds stays, at zero when the other filters leave it none. The
 * value most pieces hold comes first, whatever the filters, then the rest by name, so no value
 * moves while the shopper narrows the listing.
 */
function countFacet(
  scoped: readonly StallPiece[],
  facet: Facet,
  query: CatalogQuery
): FacetValue[] {
  const others = FACET_NAMES.filter((other) => other !== facet)
  const tallies = new Map<string, { key: string; label: string; count: number; held: number }>()
  for (const piece of scoped) {
    const value = FACETS[facet](piece)
    if (value === null) continue
    const tally = tallies.get(value.key) ?? {
      key: value.key,
      label: value.label,
      count: 0,
      held: 0,
    }
    tally.held += 1
    if (others.every((other) => passes(piece, other, query))) tally.count += 1
    tallies.set(value.key, tally)
  }
  return [...tallies.values()]
    .sort((a, b) => b.held - a.held || a.label.localeCompare(b.label, "en"))
    .map(({ key, label, count }) => ({ key, label, count }))
}

/** The price facet: the four bands in price order, each with its count, at zero too. */
function countPrices(scoped: readonly StallPiece[], query: CatalogQuery): FacetValue[] {
  const counted = new Map(countFacet(scoped, "price", query).map((value) => [value.key, value]))
  return PRICE_BANDS.map(({ key, label }) => counted.get(key) ?? { key, label, count: 0 })
}

/**
 * What a card shows of a piece, and no more. The stall's read also holds each piece's categories,
 * among them any the operator keeps internal, and its item type, and those stay behind here.
 */
const toCard = ({ handle, title, price, photo }: StallPiece): Piece => ({
  handle,
  title,
  price,
  photo,
})

/** Two pieces at one price go by name, so a listing has one order however often it is read. */
const byName = (a: StallPiece, b: StallPiece) => a.title.localeCompare(b.title, "en")

/**
 * Pieces in a sort order. The stall comes newest first, so that order needs no work. The other
 * two make a new list: `toSorted` leaves the list it was given as it was.
 */
function ordered(pieces: readonly StallPiece[], sort: CatalogSort): readonly StallPiece[] {
  switch (sort) {
    case "newest":
      return pieces
    case "price_asc":
      return pieces.toSorted((a, b) => a.price - b.price || byName(a, b))
    case "price_desc":
      return pieces.toSorted((a, b) => b.price - a.price || byName(a, b))
  }
}

/**
 * The page asked for: the stall's pieces, or the pieces of one category, that pass every facet's
 * filter, put in the sort order and then cut into pages. A page past the last has no cards. The
 * facets count over the same pieces before their filters.
 */
export function resolveCatalog(stall: readonly StallPiece[], query: CatalogQuery): CatalogResult {
  const { category, sort = "newest", page = 1 } = query
  const scoped =
    category === undefined ? stall : stall.filter((piece) => piece.categories.includes(category))
  const matched = scoped.filter((piece) =>
    FACET_NAMES.every((facet) => passes(piece, facet, query))
  )
  // The whole listing is sorted before a page is cut from it, so page 2 goes on where page 1 ended.
  const sorted = ordered(matched, sort)
  const start = (page - 1) * CATALOG_PAGE_SIZE
  return {
    cards: sorted.slice(start, start + CATALOG_PAGE_SIZE).map(toCard),
    total: matched.length,
    page,
    page_size: CATALOG_PAGE_SIZE,
    page_count: Math.ceil(matched.length / CATALOG_PAGE_SIZE),
    facets: { type: countFacet(scoped, "type", query), price: countPrices(scoped, query) },
  }
}

/** The most pieces "Similar pieces" offers: the grid's one row from 1,024 px. */
export const SIMILAR_MAX = 4

/**
 * The pieces a piece's page offers as similar: the stall's other pieces that share a category with
 * it, in the stall's order, so the newest first, four at most. Only a category in `shown` counts,
 * so one the operator keeps internal makes no piece similar. A piece the stall doesn't hold has
 * none. The old store fills the row from the piece's craft once its categories run out, and
 * leaves sold pieces out: the craft comes with slice 28, and the stock with round 3.
 */
export function similarTo(
  handle: string,
  stall: readonly StallPiece[],
  shown: ReadonlySet<string>
): Piece[] {
  const piece = stall.find((candidate) => candidate.handle === handle)
  if (!piece) return []
  const kinds = piece.categories.filter((category) => shown.has(category))
  return stall
    .filter(
      (other) =>
        other.handle !== handle && other.categories.some((category) => kinds.includes(category))
    )
    .slice(0, SIMILAR_MAX)
    .map(toCard)
}
