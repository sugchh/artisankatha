import type {
  CatalogCardDTO,
  CatalogFacetValueDTO,
  CatalogResultDTO,
  ListingState,
} from "@artisankatha/shared"

import type { Piece } from "@/lib/piece"

// A listing as the storefront's pages read it. Since lesson 103 the backend works a listing out:
// GET /store/catalog sorts, filters, counts and pages the stall, and answers in the shared
// catalogue contract (ADR 0110). These types are the pages' view of that answer, and `toListing`
// turns one into the other, so no page reads the contract's wire names.

/**
 * What a listing asks for. A part left out takes the listing's default: no `category` is the whole
 * stall, no `type` or `price` filters nothing, no `sort` is the newest first, and no `page` is the
 * first.
 */
export type ListingQuery = Partial<Pick<ListingState, "type" | "price" | "sort" | "page">> &
  Readonly<{
    /** A category's handle: the listing holds only the pieces in it. */
    category?: string
  }>

/**
 * The facets a listing offers, each with its values and how many pieces ticking one would show.
 * The craft facet joins them with the crafts.
 */
export type CatalogFacets = Readonly<{
  type: readonly CatalogFacetValueDTO[]
  price: readonly CatalogFacetValueDTO[]
}>

/**
 * One page of a listing: its cards, how many pieces match in all, its page of how many, and its
 * facets with their counts.
 */
export type Listing = Readonly<{
  cards: readonly Piece[]
  total: number
  page: number
  page_size: number
  page_count: number
  facets: CatalogFacets
}>

/** What a card shows of a piece: its handle, title, price and one photograph. */
export const cardPiece = ({ handle, title, price_paise, image }: CatalogCardDTO): Piece => ({
  handle,
  title,
  price: price_paise,
  photo: image?.url ?? null,
})

/**
 * The catalogue route's answer as a page reads it. No page reads what it applied, nor a card's
 * stock.
 */
export function toListing(answer: CatalogResultDTO): Listing {
  const { cards, total, page, page_size, page_count, facets } = answer
  return { cards: cards.map(cardPiece), total, page, page_size, page_count, facets }
}
