import { CATALOG_PAGE_SIZE, type ListingState } from "@artisankatha/shared"

import type { Piece } from "@/lib/piece"

// A listing as the old store's catalogue answers it, worked out here over the whole stall. The
// names follow the old CatalogQuery and CatalogResult, so when round 3's GET /store/catalog
// answers in the backend, a page that reads a listing changes nothing (ADR 0053). Each later
// lesson adds a part of the query: the kinds of piece, the order, then the filters.

/** What a listing asks for. A part left out takes the listing's default. */
export type CatalogQuery = Partial<Pick<ListingState, "page">>

/** One page of a listing: its cards, how many pieces it holds in all, and its page of how many. */
export type CatalogResult = Readonly<{
  cards: readonly Piece[]
  total: number
  page: number
  page_size: number
  page_count: number
}>

/** The page asked for, from the stall's pieces newest first. A page past the last has no cards. */
export function resolveCatalog(stall: readonly Piece[], { page = 1 }: CatalogQuery): CatalogResult {
  const start = (page - 1) * CATALOG_PAGE_SIZE
  return {
    cards: stall.slice(start, start + CATALOG_PAGE_SIZE),
    total: stall.length,
    page,
    page_size: CATALOG_PAGE_SIZE,
    page_count: Math.ceil(stall.length / CATALOG_PAGE_SIZE),
  }
}
