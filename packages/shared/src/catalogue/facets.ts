import { CATALOG_QUERY_MAX, CATALOG_SORTS, type CatalogSort } from "./listing"

// A listing's address, read and written in one place. `parseListingParams` turns the search
// params that Next.js hands a page into the state the listing applies: its facet values, an
// arrival batch, its order and its page. `listingSearch` writes a state back as a query string.
// So the pages, their links and their forms spell every state one way.
//
// Nothing a shopper types into an address is refused. A value nobody chose on purpose falls back:
// an unknown order to the newest, a page below one or not whole to the first. So a mangled link
// still shows the listing. A facet's blank or repeated value is dropped. Every other parameter,
// such as a tracking tag, is ignored. The old store reads the same address the same way, with zod
// (its facets.ts); these are plain functions, so the shared package needs no dependency.

/** The three facets a listing offers, in the order a query string writes them. */
export const FACET_KEYS = ["craft", "type", "price"] as const
export type FacetKey = (typeof FACET_KEYS)[number]

/** Search params as Next.js resolves them: absent, one value or several. */
export type SearchParams = Readonly<Record<string, string | string[] | undefined>>

/** What a listing applies: the facet values, the arrival batch, the order and the page. */
export type ListingState = Readonly<{
  craft: string[]
  type: string[]
  price: string[]
  batch: string | null
  sort: CatalogSort
  page: number
}>

type Param = SearchParams[string]

/**
 * Every value of a parameter, trimmed, each once, blanks dropped. A NUL is dropped too: no shopper
 * types one, and the backend refuses a request that holds one.
 */
function values(param: Param): string[] {
  const list = param === undefined ? [] : Array.isArray(param) ? param : [param]
  const typed = list.map((value) => value.replaceAll("\0", "").trim())
  return [...new Set(typed)].filter((value) => value !== "")
}

/** A parameter's first value, trimmed; null when it is missing or blank. */
function first(param: Param): string | null {
  return values(Array.isArray(param) ? param.slice(0, 1) : param)[0] ?? null
}

const isSort = (value: string | null): value is CatalogSort =>
  (CATALOG_SORTS as readonly (string | null)[]).includes(value)

/**
 * A whole number of one or more, written in digits alone; 1 for anything else. A number past the
 * safe integers is none, since the backend refuses it (`CatalogQuery`).
 */
function pageOf(param: Param): number {
  const text = first(param)
  if (text === null || !/^\d+$/.test(text)) return 1
  const page = Number(text)
  return page >= 1 && Number.isSafeInteger(page) ? page : 1
}

export function parseListingParams(params: SearchParams): ListingState {
  const sort = first(params.sort)
  return {
    craft: values(params.craft),
    type: values(params.type),
    price: values(params.price),
    batch: first(params.batch),
    sort: isSort(sort) ? sort : "newest",
    page: pageOf(params.page),
  }
}

/** Whether a facet value or a batch is applied. The order and the page are not filters. */
export function hasFilters(state: Pick<ListingState, FacetKey | "batch">): boolean {
  return state.batch !== null || FACET_KEYS.some((key) => state[key].length > 0)
}

/** The first half of a character that takes two, such as an emoji, with its second half cut off. */
const HALF_CHARACTER = /[\uD800-\uDBFF]$/

/**
 * The search page's term: the first `q`, trimmed and cut to the length a listing reads, so a
 * pasted paragraph searches its opening words. Null for a missing or blank query. The cut counts in
 * halves of an emoji, so one that straddles it goes whole: its first half alone would reach the
 * backend as another character, one too many, and be refused.
 */
export function parseSearchTerm(params: SearchParams): string | null {
  const cut = (first(params.q) ?? "").slice(0, CATALOG_QUERY_MAX)
  const term = cut.replace(HALF_CHARACTER, "").trim()
  return term === "" ? null : term
}

/**
 * The query string of a state: a search's term first when given one, then the facets in their
 * fixed order and the batch, then the order and the page when off their defaults. "" for the
 * default state with no term, so a listing's first page links to its bare path.
 */
export function listingSearch(state: Partial<ListingState>, term?: string): string {
  const pairs: string[] = term === undefined ? [] : [`q=${encodeURIComponent(term)}`]
  for (const key of FACET_KEYS) {
    for (const value of state[key] ?? []) pairs.push(`${key}=${encodeURIComponent(value)}`)
  }
  if (state.batch) pairs.push(`batch=${encodeURIComponent(state.batch)}`)
  if (state.sort !== undefined && state.sort !== "newest") pairs.push(`sort=${state.sort}`)
  if (state.page !== undefined && state.page > 1) pairs.push(`page=${state.page}`)
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`
}

/** The state with one facet value removed, back on the first page: what a filter's chip links to. */
export function withoutFacetValue(state: ListingState, key: FacetKey, value: string): ListingState {
  return { ...state, [key]: state[key].filter((applied) => applied !== value), page: 1 }
}

/** The state without its batch, back on the first page: what the batch's pill links to. */
export function withoutBatch(state: ListingState): ListingState {
  return { ...state, batch: null, page: 1 }
}

/** Every facet value and the batch removed, the order kept, back on the first page: "Clear all filters". */
export function withoutFilters(state: ListingState): ListingState {
  return { ...withoutBatch(state), craft: [], type: [], price: [] }
}
