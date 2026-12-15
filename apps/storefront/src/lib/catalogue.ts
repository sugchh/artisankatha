import {
  badgeFor,
  type CatalogBatchDTO,
  type CatalogCardDTO,
  type CatalogFacetValueDTO,
  type CatalogPhotoFacetValueDTO,
  type CatalogResultDTO,
  type CatalogTypeFacetValueDTO,
  type IsoDate,
  type ListingState,
} from "@artisankatha/shared"

import { cardCount, type Piece } from "@/lib/piece"
import { craftAndDistrict } from "@/lib/place"

// A listing as the storefront's pages read it. Since lesson 103 the backend works a listing out:
// GET /store/catalog sorts, filters, counts and pages the stall, and answers in the shared
// catalogue contract (ADR 0110). These types are the pages' view of that answer, and `toListing`
// turns one into the other, so no page reads the contract's wire names.

/**
 * What a listing asks for. A part left out takes the listing's default: no `q`, `category` or
 * `batch` (or a null batch) is the whole stall, no `craft`, `type` or `price` filters nothing, no
 * `sort` is the newest first, and no `page` is the first.
 */
export type ListingQuery = Partial<ListingState> &
  Readonly<{
    /** A search's term: the listing holds only the pieces that hold every word of it. */
    q?: string
    /** A category's handle: the listing holds only the pieces in it. */
    category?: string
    /** A craft's handle: the listing holds only that craft's pieces, as the craft's page does. */
    in_craft?: string
  }>

/**
 * The facets a listing offers, each with its values and how many pieces ticking one would show. The
 * crafts and item types come most sold first and carry their newest pieces' photographs.
 */
export type CatalogFacets = Readonly<{
  craft: readonly CatalogPhotoFacetValueDTO[]
  type: readonly CatalogTypeFacetValueDTO[]
  price: readonly CatalogFacetValueDTO[]
}>

/**
 * One page of a listing: its cards, how many pieces match in all, its page of how many, its facets
 * with their counts, and the stall's arrival batches, the newest first.
 */
export type Listing = Readonly<{
  cards: readonly Piece[]
  total: number
  page: number
  page_size: number
  page_count: number
  facets: CatalogFacets
  batches: readonly CatalogBatchDTO[]
  /** The craft a search with no piece probably meant, by its name. Null for every other listing. */
  did_you_mean: string | null
}>

/**
 * What a card shows of a piece on `today`, the day its arrival badge is judged on: its handle,
 * title, craft and district, price and one photograph, its badge, and its count.
 */
export function cardPiece(card: CatalogCardDTO, today: IsoDate): Piece {
  return {
    handle: card.handle,
    title: card.title,
    craftLine: craftAndDistrict(card),
    price: card.price_paise,
    photo: card.image?.url ?? null,
    badge: badgeFor(card, today),
    left: cardCount(card.stock_nature, card.available_quantity),
  }
}

/** The catalogue route's answer as a page reads it on `today`. No page reads what it applied. */
export function toListing(answer: CatalogResultDTO, today: IsoDate): Listing {
  const { cards, total, page, page_size, page_count, facets, batches, did_you_mean } = answer
  return {
    cards: cards.map((card) => cardPiece(card, today)),
    total,
    page,
    page_size,
    page_count,
    facets,
    batches,
    did_you_mean,
  }
}
