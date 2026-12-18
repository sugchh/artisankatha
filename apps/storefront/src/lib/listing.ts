// The listing's own rules, as pure functions, so a page reads its catalogue and then calls these. A
// craft's page has a few more of its own in lib/crafts.ts, and a search in lib/search.ts.

import {
  FACET_KEYS,
  arrivalLabel,
  hasFilters,
  listingSearch,
  pieceNoun,
  pieces,
  type CatalogBatchDTO,
  type CatalogSort,
  type FacetKey,
  type ListingState,
} from "@artisankatha/shared"
import type { UrlObject } from "node:url"

import type { CatalogFacets, Listing, ListingQuery } from "@/lib/catalogue"
import { listInWords } from "@/lib/copy"

/** A page's number, or a gap between page numbers. */
export type PageItem = number | "gap"

const WINDOW = 7

/**
 * The page numbers to link: every page up to seven. Past seven, the first and the last page, the
 * current page and its neighbours, and a gap where pages are left out.
 */
export function pageWindow(page: number, pageCount: number): PageItem[] {
  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => from + index)
  if (pageCount <= WINDOW) return range(1, pageCount)
  if (page <= 4) return [...range(1, 5), "gap", pageCount]
  if (page >= pageCount - 3) return [1, "gap", ...range(pageCount - 4, pageCount)]
  return [1, "gap", page - 1, page, page + 1, "gap", pageCount]
}

/**
 * Whether a listing has the page its address asks for. The first page always is one, so a listing
 * with no pieces shows its empty state, and any page past the last is an address nobody was given.
 */
export function hasPage({ page, page_count }: Readonly<{ page: number; page_count: number }>) {
  return page === 1 || page <= page_count
}

/**
 * A listing's path as its page and the place on it where the listing starts, if that isn't the
 * page's top: a craft's starts under its story, at "/crafts/kantha#pieces".
 */
function startOf(path: string): Readonly<{ pathname: string; hash?: string }> {
  const [pathname = "", hash] = path.split("#")
  return hash === undefined ? { pathname } : { pathname, hash }
}

/**
 * A link to a state of the listing, which lands where the listing starts. A search's links name its
 * term too, so a sort, a filter or a page keeps the search.
 */
export function listingHref(path: string, state: Partial<ListingState>, term?: string): UrlObject {
  return { ...startOf(path), search: listingSearch(state, term) }
}

/** The same as text, for a router: the path, the query, then the place. */
function addressOf(path: string, query: string): string {
  const { pathname, hash } = startOf(path)
  return `${pathname}${query}${hash === undefined ? "" : `#${hash}`}`
}

/**
 * The address a sort order asks for, built as a browser builds a GET form's address: the listing's
 * path, then the form's fields with the new sort order in place of the old one. So the Sort pill
 * and the form without scripts land on the same page. The form holds no page number, so a new sort
 * order starts on the first page.
 */
export function sortedAddress(path: string, fields: FormData, sort: CatalogSort): string {
  const query = new URLSearchParams()
  for (const [name, value] of fields) {
    // The old sort order stays out: the server reads the first `sort` in an address. A GET form
    // sends a file's name only, and a listing's form holds no file, so none is sent.
    if (name !== "sort" && typeof value === "string") query.append(name, value)
  }
  query.append("sort", sort)
  return addressOf(path, `?${query}`)
}

/** The facet panel shows for a listing of this many pieces or more. */
export const FACET_PANEL_MIN_PIECES = 12
/** A facet is drawn only when it has this many values, unless one of them is applied. */
const FACET_MIN_VALUES = 2
/** A group shows this many values, and keeps the rest behind "Show 8 more". */
const GROUP_SHOWN_VALUES = 6

/** The panel's groups, in their order and with their names. */
const PANEL_GROUPS = [
  { key: "type", label: "Item type" },
  { key: "craft", label: "Craft" },
  { key: "price", label: "Price" },
] as const satisfies readonly Readonly<{ key: FacetKey; label: string }>[]

/** One value of a group, as its row draws it. */
export type PanelValue = Readonly<{ key: string; label: string; count: number; disabled: boolean }>

/** One group of the panel: its first six values, the rest, and the values the address applies. */
export type PanelFacet = Readonly<{
  key: FacetKey
  label: string
  values: readonly PanelValue[]
  more: readonly PanelValue[]
  applied: readonly string[]
}>

/**
 * The panel's groups from the answer's facets and the filters in the address. Each value carries
 * the name and the count the answer gives it, so no word on the panel comes from the address. A
 * value the address names that the answer doesn't list gets no box, and the next submit drops it
 * (ADR 0062). A value with no pieces stays, disabled, so a group keeps its shape as the shopper
 * narrows. An applied value is never disabled: a disabled box sends nothing, so its filter would
 * drop without the shopper unticking it.
 */
export function panelFacets(
  facets: CatalogFacets,
  filters: Readonly<Record<FacetKey, readonly string[]>>
): PanelFacet[] {
  return PANEL_GROUPS.flatMap(({ key, label }) => {
    const listed = facets[key]
    const applied = filters[key].filter((value) => listed.some((one) => one.key === value))
    const values = listed.map((value) => ({
      key: value.key,
      label: value.label,
      count: value.count,
      disabled: value.count === 0 && !applied.includes(value.key),
    }))
    if (values.length < FACET_MIN_VALUES && applied.length === 0) return []
    return [
      {
        key,
        label,
        values: values.slice(0, GROUP_SHOWN_VALUES),
        more: values.slice(GROUP_SHOWN_VALUES),
        applied,
      },
    ]
  })
}

/** How many values the panel's boxes apply: the number on the Filters pill. */
export function appliedFilterCount(groups: readonly PanelFacet[]): number {
  return groups.reduce((count, group) => count + group.applied.length, 0)
}

/**
 * Whether a listing shows its filters: from twelve pieces, and while a box applies a filter, so a
 * shopper who narrowed the listing below twelve can widen it again. A sort is not a filter.
 */
export function showsFacetPanel(applied: number, total: number): boolean {
  return applied > 0 || total >= FACET_PANEL_MIN_PIECES
}

/**
 * The filters a listing applies: the address's values that the answer lists, facet by facet, and
 * the arrival batch, when the answer lists it.
 */
export type AppliedFilters = Pick<ListingState, FacetKey | "batch">

/**
 * The values the panel's boxes tick, and the batch's handle when the answer lists it (`listedBatch`).
 * A value with no box, or a batch the stall doesn't have, leaves every link the listing draws, and
 * that never changes which pieces show: no piece holds it (ADR 0063).
 */
export function appliedFilters(
  groups: readonly PanelFacet[],
  batch: string | null
): AppliedFilters {
  const of = (key: FacetKey) => [...(groups.find((group) => group.key === key)?.applied ?? [])]
  return { craft: of("craft"), type: of("type"), price: of("price"), batch }
}

/** The batch the address asks for, when the answer lists it among the stall's batches. */
export function listedBatch(
  batches: readonly CatalogBatchDTO[],
  handle: string | null
): CatalogBatchDTO | null {
  return batches.find((batch) => batch.handle === handle) ?? null
}

/** An applied value as its chip shows it: the facet or the batch, the value's key, and its name. */
export type Chip = Readonly<{ key: FacetKey | "batch"; value: string; label: string }>

/**
 * The applied values as chips: the batch first, named by its day as its pieces' badge names it,
 * then the boxes, group by group, each in its box's place. A chip is a ticked box or a listed
 * batch, so a value the answer doesn't list gets no chip, and a chip's name is the answer's
 * (ADR 0063).
 */
export function filterChips(groups: readonly PanelFacet[], batch: CatalogBatchDTO | null): Chip[] {
  const boxes = groups.flatMap(({ key, values, more, applied }) =>
    [...values, ...more]
      .filter((value) => applied.includes(value.key))
      .map((value) => ({ key, value: value.key, label: value.label }))
  )
  if (!batch) return boxes
  return [{ key: "batch", value: batch.handle, label: arrivalLabel(batch.arrived_on) }, ...boxes]
}

/** The filters without a chip's value: what the chip's link applies. */
export function withoutChip(filters: AppliedFilters, chip: Chip): AppliedFilters {
  if (chip.key === "batch") return { ...filters, batch: null }
  return { ...filters, [chip.key]: filters[chip.key].filter((value) => value !== chip.value) }
}

/**
 * The filters with no box ticked: what "Clear all filters" leaves in the filter sheet. The sheet
 * draws no batch, so the batch stays, as the chip above the cards still shows it.
 */
export function withoutBoxes(filters: AppliedFilters): AppliedFilters {
  return { ...filters, craft: [], type: [], price: [] }
}

/**
 * The filters with one value ticked or unticked, as a box of the filter sheet does. Each facet
 * keeps its values in the boxes' order, whatever order the shopper ticks them in, so one set of
 * filters has one address.
 */
export function toggled(
  groups: readonly PanelFacet[],
  filters: AppliedFilters,
  key: FacetKey,
  value: string
): AppliedFilters {
  const ticked = filters[key].includes(value)
    ? filters[key].filter((one) => one !== value)
    : [...filters[key], value]
  const group = groups.find((one) => one.key === key)
  const order = group ? [...group.values, ...group.more].map((one) => one.key) : []
  return { ...filters, [key]: order.filter((one) => ticked.includes(one)) }
}

/** Whether two sets of filters apply the same values, whatever their order. */
export function sameFilters(a: AppliedFilters, b: AppliedFilters): boolean {
  const same = (x: readonly string[], y: readonly string[]) =>
    x.length === y.length && x.every((value) => y.includes(value))
  return FACET_KEYS.every((key) => same(a[key], b[key])) && a.batch === b.batch
}

/**
 * The address of the listing with these filters, in this sort order, on its first page: written as
 * every link of the listing writes it, with no `sort=newest` and no `page=1`. So "Show pieces" in
 * the filter sheet, a chip and a page's link spell one state one way (ADR 0064).
 */
export function filteredAddress(
  path: string,
  filters: AppliedFilters,
  sort: CatalogSort,
  term?: string
): string {
  return addressOf(path, listingSearch({ ...filters, sort }, term))
}

/**
 * The address a tick in the facet panel asks for, from 1,440 px once the page's scripts run: the
 * form's ticked boxes, facet by facet in the boxes' order, its batch and a search's term, as
 * `filteredAddress` writes them. The boxes come from the form, not from the server's last answer,
 * so a second tick counts the first even before its page arrives. The form's other fields stay out:
 * the server hands over the sort order, and a new filter starts on the first page (ADR 0066).
 */
export function panelAddress(path: string, fields: FormData, sort: CatalogSort): string {
  const ticked = (key: FacetKey) => fields.getAll(key).filter((value) => typeof value === "string")
  const batch = fields.get("batch")
  const term = fields.get("q")
  return filteredAddress(
    path,
    {
      craft: ticked("craft"),
      type: ticked("type"),
      price: ticked("price"),
      batch: typeof batch === "string" && batch !== "" ? batch : null,
    },
    sort,
    typeof term === "string" ? term : undefined
  )
}

/** A listing as its parts draw it, worked out once from its address and its answer. */
export type ListingView = Readonly<{
  path: string
  /** What the listing holds before any filter. The filter sheet counts within it. */
  scope: ListingScope
  sort: CatalogSort
  groups: readonly PanelFacet[]
  batch: CatalogBatchDTO | null
  applied: AppliedFilters
  chips: readonly Chip[]
  /** The link of "Clear all filters", which keeps the sort order and goes back to the first page. */
  cleared: UrlObject
  /** Whether the listing has no piece before any filter, so there is nothing to narrow or to sort. */
  bare: boolean
}>

/**
 * What the address applies of a listing. Every link and field the listing draws comes from this, so
 * they spell only the values the panel ticks and a batch the stall has, and no word of the address
 * reaches them.
 */
export function listingView({
  path,
  scope,
  filters,
  sort,
  catalogue,
}: Readonly<{
  /**
   * The listing's address, which its form and every link of it start from. It ends in the place on
   * the page where the listing starts when that isn't its top: "/crafts/kantha#pieces".
   */
  path: string
  scope: ListingScope
  /** The values and the batch the address asks for. */
  filters: AppliedFilters
  /** The sort order the cards are in. */
  sort: CatalogSort
  catalogue: Pick<Listing, "facets" | "batches" | "total">
}>): ListingView {
  const groups = panelFacets(catalogue.facets, filters)
  const batch = listedBatch(catalogue.batches, filters.batch)
  return {
    path,
    scope,
    sort,
    groups,
    batch,
    applied: appliedFilters(groups, batch?.handle ?? null),
    chips: filterChips(groups, batch),
    cleared: listingHref(path, { sort }, termOf(scope)),
    bare: catalogue.total === 0 && !hasFilters(filters),
  }
}

/** A listing's answer, as far as its count reads it. */
export type Counted = Readonly<{ total: number; facets: CatalogFacets }>

/**
 * The item type a listing counts: the one it filters by, when the answer lists it and its record
 * names its plural. With no type, several, or one without a plural, the listing counts pieces.
 */
export function countedType(
  { facets }: Pick<Counted, "facets">,
  { type }: Pick<AppliedFilters, "type">
) {
  const [only, ...others] = type
  const counted = facets.type.find(({ key }) => key === only)
  if (others.length > 0 || !counted?.plural) return null
  return { one: counted.label.toLowerCase(), many: counted.plural }
}

/** What a listing counts, for a number of them: "diary" or "diaries", otherwise "piece" or "pieces". */
export function listingNoun(
  answer: Pick<Counted, "facets">,
  filters: Pick<AppliedFilters, "type">,
  count: number
): string {
  const type = countedType(answer, filters)
  if (type === null) return pieceNoun(count)
  return count === 1 ? type.one : type.many
}

/** A listing's count: "9 diaries" under one item type, otherwise "36 pieces". */
export function listingCount(answer: Counted, filters: Pick<AppliedFilters, "type">): string {
  return `${answer.total} ${listingNoun(answer, filters, answer.total)}`
}

/**
 * The filter sheet's button for what its ticks would show: "Show 9 diaries", "Show 36 pieces", or
 * "No pieces match", which applies nothing.
 */
export function showPiecesLabel(answer: Counted, filters: Pick<AppliedFilters, "type">): string {
  return answer.total === 0 ? "No pieces match" : `Show ${listingCount(answer, filters)}`
}

/**
 * The filter sheet's line under its title: the listing's name and every piece it holds before any
 * filter, "Home and living, 34 pieces". The shop gives no name, and counts its pieces alone.
 */
export function sheetContext(name: string | null, total: number): string {
  return name === null ? pieces(total) : `${name}, ${pieces(total)}`
}

/** The storefront's route that counts the pieces a set of filters would show (ADR 0065). */
const COUNT_PATH = "/api/listing-count"

/** What the count route answers: how many pieces the ticks would show, and the button's words for it. */
export type ListingCount = Readonly<{ total: number; label: string }>

/**
 * What a listing holds before any filter: the whole stall, a category, a craft or what a search
 * finds.
 */
export type ListingScope = Readonly<
  | { kind: "stall" }
  | { kind: "category" | "craft"; handle: string }
  | { kind: "search"; term: string }
>

/** A search's term, which the form and every address of it keep. None for any other listing. */
export function termOf(scope: ListingScope): string | undefined {
  return scope.kind === "search" ? scope.term : undefined
}

/** A scope as the catalogue's query spells it, and the count route's address with it. */
export function scopeQuery(scope: ListingScope): Pick<ListingQuery, "q" | "category" | "in_craft"> {
  switch (scope.kind) {
    case "stall":
      return {}
    case "category":
      return { category: scope.handle }
    case "craft":
      return { in_craft: scope.handle }
    case "search":
      return { q: scope.term }
  }
}

/**
 * The count route's address for the sheet's ticks: the listing's category, craft or search, or none
 * for the whole stall, its batch, then the ticks group by group. No sort and no page, since neither
 * changes the count.
 */
export function countAddress(scope: ListingScope, filters: AppliedFilters): string {
  const query = new URLSearchParams(scopeQuery(scope))
  if (filters.batch !== null) query.append("batch", filters.batch)
  for (const { key } of PANEL_GROUPS) {
    for (const value of filters[key]) query.append(key, value)
  }
  const search = query.toString()
  return search === "" ? COUNT_PATH : `${COUNT_PATH}?${search}`
}

/** What the panel after a listing's last piece says, and where its one action leads. */
export type EndPanelCopy = Readonly<{
  title: string
  line: string | null
  /** To the crafts index, to the shop, or to this listing with its filters cleared. */
  action: Readonly<{ to: "crafts" | "shop" | "clear"; label: string }>
}>

/** The end panel's way to every craft, once a listing has nothing nearer to offer. */
export const TO_CRAFTS = { to: "crafts", label: "See all crafts" } as const

/** The verb after a count of pieces: "1 more piece waits", "26 more pieces wait". */
const waits = (count: number) => (count === 1 ? "waits" : "wait")

/**
 * The end panel of a listing whose filters leave pieces out: how many, and the way to all of them.
 * Each kind of listing says in its own words which pieces it means.
 */
export function outsideFilters({
  noun,
  outside,
  which,
  all,
}: {
  /** What the listing counts, for one of them: "diary", otherwise "piece". */
  noun: string
  /** How many pieces the filters leave out. */
  outside: number
  /** Those pieces after "26 more": "Kantha pieces". */
  which: string
  /** Every piece after "See all": "35 Kantha pieces". */
  all: string
}): EndPanelCopy {
  return {
    title: `That's every ${noun} that matches`,
    line: `${outside} more ${which} ${waits(outside)} outside your filters.`,
    action: { to: "clear", label: `See all ${all}` },
  }
}

/**
 * The end panel of the shop and of a kind of piece (DESIGN.md). Under filters it leads to the
 * pieces they leave out. Otherwise a kind of piece leads to the rest of the stall, and the shop to
 * the crafts, which it names.
 */
export function listingEndPanel({
  category,
  outside,
  total,
  store,
  crafts,
  noun,
}: {
  /** The kind of piece by its name. Null on the shop. */
  category: string | null
  /** How many of the listing's pieces the filters leave out. */
  outside: number
  /** How many pieces the listing holds before any filter. */
  total: number
  /** How many pieces the whole stall has for sale. */
  store: number
  /** The names of the crafts with pieces for sale, in the stall's order. */
  crafts: readonly string[]
  /** What the listing counts, for one of them: "diary", otherwise "piece". */
  noun: string
}): EndPanelCopy {
  const where = category === null ? "" : ` in ${category}`
  if (outside > 0) {
    return outsideFilters({
      noun,
      outside,
      which: `${pieceNoun(outside)}${where}`,
      all: `${pieces(total)}${where}`,
    })
  }
  if (category === null) {
    const named = crafts.length === 1 ? "1 craft" : `${crafts.length} crafts`
    return {
      title: "That's every piece in the stall",
      line: crafts.length === 0 ? null : `${named}: ${listInWords(crafts)}.`,
      action: TO_CRAFTS,
    }
  }
  const title = `That's every piece in ${category}`
  const elsewhere = store - total
  if (elsewhere === 0) return { title, line: null, action: TO_CRAFTS }
  return {
    title,
    line: `${elsewhere} more ${pieceNoun(elsewhere)} ${waits(elsewhere)} in the rest of the stall.`,
    action: { to: "shop", label: `See all ${pieces(store)}` },
  }
}
