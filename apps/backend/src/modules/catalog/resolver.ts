import {
  CATALOG_PAGE_SIZE,
  PRICE_BANDS,
  priceBandOf,
  type CatalogBatchDTO,
  type CatalogFacetValueDTO,
  type CatalogProductDTO,
  type CatalogQueryInput,
  type CatalogResultDTO,
} from "@artisankatha/shared"

import type { ShownPiece } from "./shape"

// The catalogue's answers, worked out over the pieces of one load: pure functions, so a route
// reads the pieces once and these filter, count, sort and cut a page (ADR 0110), or pick one
// piece's page and its similar pieces (ADR 0114). A listing holds the pieces that can be bought,
// in stock or made to order. A sold piece stays at its own address and leaves every listing. The
// newest come first by the day their arrival batch arrived (ADR 0116). The craft facet joins these
// with the craft pages (slice 41), and a search with slice 42.

type Facet = "type" | "price"
type FacetValue = Readonly<{ key: string; label: string }>

/**
 * One definition for each facet: the value a piece holds, which the filter and the counts both
 * read. A piece without an item type holds no value of that facet.
 */
const FACETS: Readonly<Record<Facet, (piece: ShownPiece) => FacetValue | null>> = {
  type: (piece) => piece.type,
  price: (piece) => priceBandOf(piece.card.price_paise),
}
const FACET_NAMES = Object.keys(FACETS) as Facet[]

/**
 * Whether a piece passes one facet's filter. With nothing ticked every piece does. With values
 * ticked, a piece passes when it holds one of them: ticks in one facet widen the listing.
 */
function passes(piece: ShownPiece, facet: Facet, query: CatalogQueryInput): boolean {
  const ticked = query[facet]
  if (ticked.length === 0) return true
  const value = FACETS[facet](piece)
  return value !== null && ticked.includes(value.key)
}

const isSold = (piece: ShownPiece) => piece.card.availability === "sold_out"

/**
 * Whether a piece belongs to the listing before any facet's filter: its category and its arrival
 * batch, unsold.
 */
function inScope(piece: ShownPiece, query: CatalogQueryInput): boolean {
  if (isSold(piece)) return false
  if (query.batch !== undefined && piece.batch?.handle !== query.batch) return false
  return query.category === undefined || piece.categories.includes(query.category)
}

/**
 * A facet's values with their counts. A value counts the pieces it would show under every other
 * facet's filter but not its own, so a ticked value never hides its neighbours' counts. A value
 * that any piece in the listing holds stays, at zero when the other filters leave it none. The
 * value most pieces hold comes first, whatever the filters, then the rest by name, so no value
 * moves while the shopper narrows the listing.
 */
function countFacet(
  scoped: readonly ShownPiece[],
  facet: Facet,
  query: CatalogQueryInput
): CatalogFacetValueDTO[] {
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
function countPrices(
  scoped: readonly ShownPiece[],
  query: CatalogQueryInput
): CatalogFacetValueDTO[] {
  const counted = new Map(countFacet(scoped, "price", query).map((value) => [value.key, value]))
  return PRICE_BANDS.map(({ key, label }) => counted.get(key) ?? { key, label, count: 0 })
}

/**
 * Every arrival batch with a shown piece, the newest first, each with how many shown pieces it
 * holds. A sold piece counts: it is still a piece of its batch.
 */
export function batchesOf(pieces: readonly ShownPiece[]): CatalogBatchDTO[] {
  const batches = new Map<string, CatalogBatchDTO>()
  for (const { batch } of pieces) {
    if (!batch) continue
    const entry = batches.get(batch.handle) ?? { ...batch, count: 0 }
    entry.count += 1
    batches.set(batch.handle, entry)
  }
  return [...batches.values()].sort(
    (a, b) => b.arrived_on.localeCompare(a.arrived_on) || a.title.localeCompare(b.title, "en")
  )
}

/**
 * The listing's order. The newest first is by the day a piece's batch arrived, not the day the
 * operator entered it: a piece in no batch comes after every batch, since an empty day sorts below
 * every day. Then by the moment Medusa saved each piece, then by handle, so pieces saved in one
 * moment keep one order. Two pieces at one price go by name.
 */
function compare(sort: CatalogQueryInput["sort"]): (a: ShownPiece, b: ShownPiece) => number {
  const byName = (a: ShownPiece, b: ShownPiece) => a.card.title.localeCompare(b.card.title, "en")
  switch (sort) {
    case "newest":
      return (a, b) =>
        (b.batch?.arrived_on ?? "").localeCompare(a.batch?.arrived_on ?? "") ||
        b.created_at.localeCompare(a.created_at) ||
        a.card.handle.localeCompare(b.card.handle)
    case "price_asc":
      return (a, b) => a.card.price_paise - b.card.price_paise || byName(a, b)
    case "price_desc":
      return (a, b) => b.card.price_paise - a.card.price_paise || byName(a, b)
  }
}

/**
 * One page of a listing: the pieces in its scope that pass every facet's filter, in the sort order,
 * cut into pages after the sort, so page 2 goes on where page 1 ended. A page past the last has no
 * cards. The facets count over the same pieces before their filters. The batches are the whole
 * stall's, whatever the scope, so the home finds the newest from any listing.
 */
export function resolveCatalog(
  pieces: readonly ShownPiece[],
  query: CatalogQueryInput
): CatalogResultDTO {
  const scoped = pieces.filter((piece) => inScope(piece, query))
  const matched = scoped
    .filter((piece) => FACET_NAMES.every((facet) => passes(piece, facet, query)))
    .sort(compare(query.sort))
  const start = (query.page - 1) * CATALOG_PAGE_SIZE
  return {
    cards: matched.slice(start, start + CATALOG_PAGE_SIZE).map((piece) => piece.card),
    total: matched.length,
    page: query.page,
    page_size: CATALOG_PAGE_SIZE,
    page_count: Math.ceil(matched.length / CATALOG_PAGE_SIZE),
    facets: { type: countFacet(scoped, "type", query), price: countPrices(scoped, query) },
    batches: batchesOf(pieces),
    applied: {
      category: query.category ?? null,
      batch: query.batch ?? null,
      type: query.type,
      price: query.price,
      sort: query.sort,
    },
  }
}

/** How many similar pieces a piece's page offers. */
const SIMILAR_MAX = 4

/**
 * The pieces a piece's page offers after it: those of its categories first, then those of its
 * craft, each group newest first, never the piece itself or a sold one, four at most.
 */
export function similarTo(piece: ShownPiece, pieces: readonly ShownPiece[]): ShownPiece[] {
  const others = pieces.filter(
    (candidate) => candidate.card.handle !== piece.card.handle && !isSold(candidate)
  )
  const inCategory = (candidate: ShownPiece) =>
    candidate.categories.some((category) => piece.categories.includes(category))
  const sameCategory = others.filter(inCategory)
  const sameCraft = others.filter(
    (candidate) => !inCategory(candidate) && candidate.card.craft.handle === piece.card.craft.handle
  )
  const newest = compare("newest")
  return [...sameCategory.sort(newest), ...sameCraft.sort(newest)].slice(0, SIMILAR_MAX)
}

/** A piece's own page: its parts from the load, and the cards of its similar pieces. */
export function productDto(piece: ShownPiece, pieces: readonly ShownPiece[]): CatalogProductDTO {
  return {
    product: piece.product,
    variants: piece.variants,
    facts: piece.facts,
    craft: piece.card.craft,
    batch: piece.batch,
    similar: similarTo(piece, pieces).map((similar) => similar.card),
  }
}
