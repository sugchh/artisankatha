import type {
  CatalogCardDTO,
  CatalogFacetValueDTO,
  CatalogResultDTO,
  ListingState,
} from "@artisankatha/shared"

import type { Piece, StallPiece } from "@/lib/piece"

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

/** What a card shows of a piece in a listing: its handle, title, price and one photograph. */
const cardPiece = ({ handle, title, price_paise, image }: CatalogCardDTO): Piece => ({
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

/** The most pieces "Similar pieces" offers: the grid's one row from 1,024 px. */
export const SIMILAR_MAX = 4

/**
 * What a card shows of a stall piece, and no more. The stall's read also holds each piece's
 * categories, among them any the operator keeps internal, and its item type, and those stay behind
 * here.
 */
const toCard = ({ handle, title, price, photo }: StallPiece): Piece => ({
  handle,
  title,
  price,
  photo,
})

/**
 * The pieces a piece's page offers as similar: the stall's other pieces that share a category with
 * it, in the stall's order, so the newest first, four at most. Only a category in `shown` counts,
 * so one the operator keeps internal makes no piece similar. A piece the stall doesn't hold has
 * none. The old store's product route answers them, from the piece's category and then its craft,
 * with sold pieces left out. That route comes with slice 32, and the craft with slice 41.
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
