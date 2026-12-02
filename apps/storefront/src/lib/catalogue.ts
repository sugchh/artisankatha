import { CATALOG_PAGE_SIZE, type ListingState } from "@artisankatha/shared"

import type { Piece, StallPiece } from "@/lib/piece"

// A listing as the old store's catalogue answers it, worked out here over the whole stall. The
// names follow the old CatalogQuery and CatalogResult, so when round 3's GET /store/catalog
// answers in the backend, a page that reads a listing changes nothing (ADR 0053). Each later
// lesson adds a part of the query: the order, then the filters.

/**
 * What a listing asks for. A part left out takes the listing's default: no `category` is the whole
 * stall, and no `page` is the first.
 */
export type CatalogQuery = Partial<Pick<ListingState, "page">> &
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

/**
 * The page asked for, from the stall's pieces newest first, or from the pieces of one category.
 * A page past the last has no cards.
 */
export function resolveCatalog(
  stall: readonly StallPiece[],
  { category, page = 1 }: CatalogQuery
): CatalogResult {
  const listed =
    category === undefined ? stall : stall.filter((piece) => piece.categories.includes(category))
  const start = (page - 1) * CATALOG_PAGE_SIZE
  return {
    cards: listed.slice(start, start + CATALOG_PAGE_SIZE).map(toCard),
    total: listed.length,
    page,
    page_size: CATALOG_PAGE_SIZE,
    page_count: Math.ceil(listed.length / CATALOG_PAGE_SIZE),
  }
}
