import {
  CATALOG_FACET_PHOTOS,
  CATALOG_PAGE_SIZE,
  COMMON_SPELLINGS,
  CRAFTS,
  PRICE_BANDS,
  normalizeTerm,
  priceBandOf,
  storeSpellingOf,
  suggestCraft,
  type AvailabilityDTO,
  type CatalogBatchDTO,
  type CatalogFacetValueDTO,
  type CatalogPhotoFacetValueDTO,
  type CatalogProductDTO,
  type CatalogQueryInput,
  type CatalogResultDTO,
  type CatalogTypeFacetValueDTO,
} from "@artisankatha/shared"

import type { Catalogue, ShownPiece } from "./shape"

// The catalogue's answers, worked out over the pieces of one load: pure functions, so a route
// reads the pieces once and these filter, count, sort and cut a page (ADR 0110), or pick one
// piece's page and its similar pieces (ADR 0114). A listing holds the pieces that can be bought,
// in stock or made to order. A sold piece stays at its own address and leaves every listing, its
// craft's page and a search too. The newest come first by the day their arrival batch arrived
// (ADR 0116). A search is a listing scoped to its term: the pieces that hold every word of it.

type Facet = "craft" | "type" | "price"
type FacetValue = Readonly<{ key: string; label: string; plural?: string | null }>

/**
 * One definition for each facet: the value a piece holds, which the filter and the counts both
 * read. A piece without an item type holds no value of that facet.
 */
const FACETS: Readonly<Record<Facet, (piece: ShownPiece) => FacetValue | null>> = {
  craft: ({ card: { craft } }) => ({ key: craft.handle, label: craft.name }),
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
 * One word of a search, folded, with the spellings that match it: its own, and the store's for a
 * common spelling of an item type, so "sari" finds a saree and a title spelt "sari" both.
 */
type Term = Readonly<{ word: string; spellings: readonly string[] }>

const termsOf = (q: string): Term[] =>
  normalizeTerm(q)
    .split(" ")
    .filter((word) => word !== "")
    .map((word) => ({ word, spellings: [word, storeSpellingOf(word)] }))

/**
 * Each craft's other spellings and its name in its own script, as folded words: "dhokra", "ডোকরা".
 * A search finds a craft by a whole one of them. A part of one would find too much: Sabai is also
 * "natural-fibre basketry", and "basket" would list its trays and its hat.
 */
const OTHER_NAMES = new Map<string, ReadonlySet<string>>(
  CRAFTS.map(({ handle, aliases, native_name }) => [
    handle,
    new Set(normalizeTerm([...aliases, native_name].join(" ")).split(" ")),
  ])
)

const holds = (piece: ShownPiece, { spellings }: Term) =>
  spellings.some(
    (spelling) =>
      piece.search_text.includes(spelling) ||
      OTHER_NAMES.get(piece.card.craft.handle)?.has(spelling)
  )

/** Whether a piece holds every word of a search. A search with no word, "!!!", finds nothing. */
const found = (piece: ShownPiece, terms: readonly Term[]) =>
  terms.length > 0 && terms.every((term) => holds(piece, term))

/**
 * The craft a search with no piece probably meant, of the crafts with a piece for sale, weighed on
 * the words that no piece holds and that spell no item type. So "kanta saree" offers Kantha, since
 * a piece holds "saree", and "sari" never offers Sabai, two letters away, on a day with no saree.
 */
function suggestionFor(terms: readonly Term[], pieces: readonly ShownPiece[]): string | null {
  const unknown = terms.filter(
    (term) => !COMMON_SPELLINGS.has(term.word) && !pieces.some((piece) => holds(piece, term))
  )
  const forSale = new Set(
    pieces.filter((piece) => !isSold(piece)).map((piece) => piece.card.craft.handle)
  )
  return suggestCraft(
    unknown.map((term) => term.word).join(" "),
    CRAFTS.filter((craft) => forSale.has(craft.handle))
  )
}

/**
 * Whether a piece belongs to the listing before any facet's filter: its category, its arrival
 * batch, on a craft's page its craft, and in a search every word of it, unsold.
 */
function inScope(
  piece: ShownPiece,
  query: CatalogQueryInput,
  terms: readonly Term[] | null
): boolean {
  if (isSold(piece)) return false
  if (query.batch !== undefined && piece.batch?.handle !== query.batch) return false
  if (query.in_craft !== undefined && piece.card.craft.handle !== query.in_craft) return false
  if (query.category !== undefined && !piece.categories.includes(query.category)) return false
  return terms === null || found(piece, terms)
}

/** A value of a facet, with the listing's pieces that it counts. */
type Tally = { value: FacetValue; counted: ShownPiece[] }

/**
 * A facet's values, each with the pieces it would show under every other facet's filter but not
 * its own, so a ticked value never hides its neighbours' counts. A value that any piece in the
 * listing holds stays, at zero when the other filters leave it none.
 */
function tallyFacet(
  scoped: readonly ShownPiece[],
  facet: Facet,
  query: CatalogQueryInput
): Tally[] {
  const others = FACET_NAMES.filter((other) => other !== facet)
  const tallies = new Map<string, Tally>()
  for (const piece of scoped) {
    const value = FACETS[facet](piece)
    if (value === null) continue
    const tally = tallies.get(value.key) ?? { value, counted: [] }
    if (others.every((other) => passes(piece, other, query))) tally.counted.push(piece)
    tallies.set(value.key, tally)
  }
  return [...tallies.values()]
}

/**
 * The crafts or the item types in the one order every list of them keeps: the most sold first, then
 * the one with the most pieces for sale in the whole stall, then by name. A listing's scope and
 * filters change none of the three, so no value moves as the shopper narrows a listing, and two
 * listings side by side say nothing of what sold.
 */
function mostSoldFirst(
  tallies: Tally[],
  facet: "craft" | "type",
  { pieces, sold }: Catalogue
): Tally[] {
  const forSale = new Map<string, number>()
  for (const piece of pieces) {
    const value = isSold(piece) ? null : FACETS[facet](piece)
    if (value) forSale.set(value.key, (forSale.get(value.key) ?? 0) + 1)
  }
  const soldOf = ({ value }: Tally) => sold[facet][value.key] ?? 0
  const forSaleOf = ({ value }: Tally) => forSale.get(value.key) ?? 0
  return tallies.sort(
    (a, b) =>
      soldOf(b) - soldOf(a) ||
      forSaleOf(b) - forSaleOf(a) ||
      a.value.label.localeCompare(b.value.label, "en")
  )
}

const facetValue = ({ value: { key, label }, counted }: Tally): CatalogFacetValueDTO => ({
  key,
  label,
  count: counted.length,
})

const photoFacetValue = (tally: Tally): CatalogPhotoFacetValueDTO => ({
  ...facetValue(tally),
  images: tally.counted
    .flatMap(({ card }) => (card.image ? [card.image] : []))
    .slice(0, CATALOG_FACET_PHOTOS),
})

const typeFacetValue = (tally: Tally): CatalogTypeFacetValueDTO => ({
  ...photoFacetValue(tally),
  plural: tally.value.plural ?? null,
})

/** The price facet: the four bands in price order, each with its count, at zero too. */
function countPrices(
  scoped: readonly ShownPiece[],
  query: CatalogQueryInput
): CatalogFacetValueDTO[] {
  const bands = new Map(
    tallyFacet(scoped, "price", query).map((tally) => [tally.value.key, facetValue(tally)])
  )
  return PRICE_BANDS.map(({ key, label }) => bands.get(key) ?? { key, label, count: 0 })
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
export function resolveCatalog(catalogue: Catalogue, query: CatalogQueryInput): CatalogResultDTO {
  const { pieces } = catalogue
  const terms = query.q === undefined ? null : termsOf(query.q)
  // Newest first before anything reads them, so a facet's first photographs are its newest pieces'.
  const scoped = pieces.filter((piece) => inScope(piece, query, terms)).sort(compare("newest"))
  const matched = scoped
    .filter((piece) => FACET_NAMES.every((facet) => passes(piece, facet, query)))
    .sort(compare(query.sort))
  const start = (query.page - 1) * CATALOG_PAGE_SIZE
  const facet = (of: "craft" | "type") =>
    mostSoldFirst(tallyFacet(scoped, of, query), of, catalogue)
  return {
    cards: matched.slice(start, start + CATALOG_PAGE_SIZE).map((piece) => piece.card),
    total: matched.length,
    page: query.page,
    page_size: CATALOG_PAGE_SIZE,
    page_count: Math.ceil(matched.length / CATALOG_PAGE_SIZE),
    facets: {
      craft: facet("craft").map(photoFacetValue),
      type: facet("type").map(typeFacetValue),
      price: countPrices(scoped, query),
    },
    batches: batchesOf(pieces),
    applied: {
      q: query.q ?? null,
      category: query.category ?? null,
      batch: query.batch ?? null,
      in_craft: query.in_craft ?? null,
      craft: query.craft,
      type: query.type,
      price: query.price,
      sort: query.sort,
    },
    // Only when the search itself found nothing: a filter that empties it says nothing of a word.
    did_you_mean: terms && scoped.length === 0 ? suggestionFor(terms, pieces) : null,
  }
}

/** How many similar pieces a piece's page offers: the storefront's row at its widest (ADR 0181). */
const SIMILAR_MAX = 5

/**
 * The pieces a piece's page offers after it: those of its categories first, then those of its
 * craft, each group newest first, never the piece itself or a sold one, five at most.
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

/**
 * The availability route's answer: each variant asked about, in the order asked, with its state
 * and count from the live load (ADR 0137). A variant of no shown piece is left out, so the route
 * never describes a hidden piece. So is one whose stock nothing caps: no count or hold changes it,
 * and the storefront reads the catalogue's own answer for it.
 */
export function availabilityDto(
  variantIds: readonly string[],
  pieces: readonly ShownPiece[]
): AvailabilityDTO {
  const variants = new Map(
    pieces.flatMap((piece) => piece.variants.map((variant) => [variant.id, variant] as const))
  )
  return {
    variants: variantIds.flatMap((id) => {
      const variant = variants.get(id)
      if (!variant || variant.available_quantity === null) return []
      const { availability: state, available_quantity } = variant
      return [{ variant_id: id, state, available_quantity }]
    }),
  }
}
