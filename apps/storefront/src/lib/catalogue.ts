import { CATALOG_PAGE_SIZE, type CatalogSort, type ListingState } from "@artisankatha/shared"

import type { Piece, StallPiece } from "@/lib/piece"

// A listing as the old store's catalogue answers it, worked out here over the whole stall. The
// names follow the old CatalogQuery and CatalogResult, so when round 3's GET /store/catalog
// answers in the backend, a page that reads a listing changes nothing (ADR 0053). The query holds
// the sort order since lesson 53. The filters come next.

/**
 * What a listing asks for. A part left out takes the listing's default: no `category` is the whole
 * stall, no `sort` is the newest first, and no `page` is the first.
 */
export type CatalogQuery = Partial<Pick<ListingState, "sort" | "page">> &
  Readonly<{
    /** A category's handle: the listing holds only the pieces in it. */
    category?: string
  }>

/** One page of a listing: its cards, how many pieces it holds in all, and its page of how many. */
export type CatalogResult = Readonly<{
  cards: readonly Piece[]
  total: number
  page: number
  page_size: number
  page_count: number
}>

/**
 * What a card shows of a piece, and no more. The stall's read also holds each piece's categories,
 * among them any the operator keeps internal, and those stay behind here.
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
 * The page asked for: the stall's pieces, or the pieces of one category, put in the sort order
 * and then cut into pages. A page past the last has no cards.
 */
export function resolveCatalog(
  stall: readonly StallPiece[],
  { category, sort = "newest", page = 1 }: CatalogQuery
): CatalogResult {
  const listed =
    category === undefined ? stall : stall.filter((piece) => piece.categories.includes(category))
  // The whole listing is sorted before a page is cut from it, so page 2 goes on where page 1 ended.
  const sorted = ordered(listed, sort)
  const start = (page - 1) * CATALOG_PAGE_SIZE
  return {
    cards: sorted.slice(start, start + CATALOG_PAGE_SIZE).map(toCard),
    total: listed.length,
    page,
    page_size: CATALOG_PAGE_SIZE,
    page_count: Math.ceil(listed.length / CATALOG_PAGE_SIZE),
  }
}
