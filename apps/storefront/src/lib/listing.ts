// The listing's own rules, as pure functions, so a page reads its catalogue and then calls these.
// The old store's lib/listing.ts holds the rest of them: the craft's and the search's.

import {
  arrivalLabel,
  listingSearch,
  type CatalogBatchDTO,
  type CatalogSort,
  type ListingState,
} from "@artisankatha/shared"

import type { CatalogFacets } from "@/lib/catalogue"
import { pieces } from "@/lib/copy"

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
  return `${path}?${query}`
}

/** The facet panel shows for a listing of this many pieces or more. */
export const FACET_PANEL_MIN_PIECES = 12
/** A facet is drawn only when it has this many values, unless one of them is applied. */
const FACET_MIN_VALUES = 2
/** A group shows this many values, and keeps the rest behind "Show 8 more". */
const GROUP_SHOWN_VALUES = 6

/** The panel's groups, in their order and with their names. The craft joins with the crafts. */
const PANEL_GROUPS = [
  { key: "type", label: "Item type" },
  { key: "price", label: "Price" },
] as const

/** One value of a group, as its row draws it. */
export type PanelValue = Readonly<{ key: string; label: string; count: number; disabled: boolean }>

/** One group of the panel: its first six values, the rest, and the values the address applies. */
export type PanelFacet = Readonly<{
  key: keyof CatalogFacets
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
  filters: Readonly<Record<keyof CatalogFacets, readonly string[]>>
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
export type AppliedFilters = Pick<ListingState, keyof CatalogFacets | "batch">

/**
 * The values the panel's boxes tick, and the batch's handle when the answer lists it (`listedBatch`).
 * A value with no box, or a batch the stall doesn't have, leaves every link the listing draws, and
 * that never changes which pieces show: no piece holds it (ADR 0063).
 */
export function appliedFilters(
  groups: readonly PanelFacet[],
  batch: string | null
): AppliedFilters {
  const of = (key: keyof CatalogFacets) => [
    ...(groups.find((group) => group.key === key)?.applied ?? []),
  ]
  return { type: of("type"), price: of("price"), batch }
}

/** The batch the address asks for, when the answer lists it among the stall's batches. */
export function listedBatch(
  batches: readonly CatalogBatchDTO[],
  handle: string | null
): CatalogBatchDTO | null {
  return batches.find((batch) => batch.handle === handle) ?? null
}

/** An applied value as its chip shows it: the facet or the batch, the value's key, and its name. */
export type Chip = Readonly<{ key: keyof CatalogFacets | "batch"; value: string; label: string }>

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
  return { ...filters, type: [], price: [] }
}

/**
 * The filters with one value ticked or unticked, as a box of the filter sheet does. Each facet
 * keeps its values in the boxes' order, whatever order the shopper ticks them in, so one set of
 * filters has one address.
 */
export function toggled(
  groups: readonly PanelFacet[],
  filters: AppliedFilters,
  key: keyof CatalogFacets,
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
  return same(a.type, b.type) && same(a.price, b.price) && a.batch === b.batch
}

/**
 * The address of the listing with these filters, in this sort order, on its first page: written as
 * every link of the listing writes it, with no `sort=newest` and no `page=1`. So "Show pieces" in
 * the filter sheet, a chip and a page's link spell one state one way (ADR 0064).
 */
export function filteredAddress(path: string, filters: AppliedFilters, sort: CatalogSort): string {
  return `${path}${listingSearch({ ...filters, sort })}`
}

/**
 * The address a tick in the facet panel asks for, from 1,440 px once the page's scripts run: the
 * form's ticked boxes, facet by facet in the boxes' order, and its batch, as `filteredAddress`
 * writes them. The boxes come from the form, not from the server's last answer, so a second tick
 * counts the first even before its page arrives. The form's other fields stay out: the server
 * hands over the sort order, and a new filter starts on the first page (ADR 0066).
 */
export function panelAddress(path: string, fields: FormData, sort: CatalogSort): string {
  const ticked = (key: keyof CatalogFacets) =>
    fields.getAll(key).filter((value) => typeof value === "string")
  const batch = fields.get("batch")
  return filteredAddress(
    path,
    {
      type: ticked("type"),
      price: ticked("price"),
      batch: typeof batch === "string" && batch !== "" ? batch : null,
    },
    sort
  )
}

/**
 * The filter sheet's button for the pieces its ticks would show: "Show 9 pieces", or "No pieces
 * match", which applies nothing. A count the store couldn't read leaves "Show pieces", which still
 * applies the ticks.
 */
export function showPiecesLabel(total: number | null): string {
  if (total === null) return "Show pieces"
  return total === 0 ? "No pieces match" : `Show ${pieces(total)}`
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

/** What the count route answers: how many pieces the ticks would show. */
export type ListingCount = Readonly<{ total: number }>

/**
 * The count route's address for the sheet's ticks: the listing's category, or none for the whole
 * stall, its batch, then the ticks group by group. No sort and no page, since neither changes the
 * count.
 */
export function countAddress(category: string | null, filters: AppliedFilters): string {
  const query = new URLSearchParams(category === null ? {} : { category })
  if (filters.batch !== null) query.append("batch", filters.batch)
  for (const { key } of PANEL_GROUPS) {
    for (const value of filters[key]) query.append(key, value)
  }
  const search = query.toString()
  return search === "" ? COUNT_PATH : `${COUNT_PATH}?${search}`
}
