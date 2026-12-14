import {
  hasFilters,
  listingSearch,
  type CatalogSort,
  type ListingState,
} from "@artisankatha/shared"
import Link from "next/link"

import { EmptyState } from "@/components/feedback/empty-state"
import type { Crumb } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { FacetChips } from "@/components/listing/facet-chips"
import { FacetPanel } from "@/components/listing/facet-panel"
import { FacetPanelLive } from "@/components/listing/facet-panel-live"
import { Filters } from "@/components/listing/filters"
import { ListingPagination } from "@/components/listing/listing-pagination"
import { Sort } from "@/components/listing/sort"
import { PieceGrid } from "@/components/piece/piece-card"
import { buttonVariants } from "@/components/ui/button-variants"
import type { Listing } from "@/lib/catalogue"
import { pieces, sortPhrase } from "@/lib/copy"
import { pageContainer } from "@/lib/layout"
import {
  appliedFilterCount,
  appliedFilters,
  filterChips,
  listedBatch,
  panelFacets,
  sheetContext,
  showsFacetPanel,
  withoutChip,
} from "@/lib/listing"
import { withoutArrivalBadge } from "@/lib/piece"
import { cn } from "@/lib/utils"

/**
 * A listing as a page: the shop, and each kind of piece. The trail, then the listing's name as the
 * h1, with the operator's sentence about it when there is one: under the h1, and beside it from
 * 1,024 px. Then one form: the toolbar with the count, the chips, Filters and Sort, the facet
 * panel, the cards and the pages. Each page file reads its own catalogue and hands it over, so this
 * part reads nothing.
 */
export function ListingPage({
  trail,
  page,
  intro = null,
  filters,
  sort,
  catalogue,
  scope,
  wayOn,
}: {
  /** The pages above this one, the nearest last. */
  trail: readonly Crumb[]
  /** This listing: its name heads the page, and its path carries each page's link. */
  page: Crumb
  /** A sentence under the name. Only a category has one, and only when the operator wrote it. */
  intro?: string | null
  /**
   * The values the address filters by, and its batch. The panel ticks the values, the batch has its
   * chip, and each page's link keeps them.
   */
  filters: Pick<ListingState, "type" | "price" | "batch">
  /** The sort order the cards are in: Sort shows it, and each page's link keeps it. */
  sort: CatalogSort
  catalogue: Listing
  /**
   * The listing before any filter: its category, null for the whole stall, and how many pieces it
   * holds. The filter sheet counts within it, and its line names it.
   */
  scope: Readonly<{ category: string | null; total: number }>
  /** Where a listing with no pieces and no filter sends the shopper. */
  wayOn: Readonly<{ label: string; path: string }>
}) {
  const groups = panelFacets(catalogue.facets, filters)
  const ticked = appliedFilterCount(groups)
  const panel = showsFacetPanel(ticked, catalogue.total)
  const batch = listedBatch(catalogue.batches, filters.batch)
  // The links below spell only the values the panel ticks and a batch the stall has, so no word of
  // the address reaches them.
  const applied = appliedFilters(groups, batch?.handle ?? null)
  const chips = filterChips(groups, batch)
  // The state the address asks for. The panel is drawn afresh for each one.
  const state = listingSearch({ ...applied, sort, page: catalogue.page })
  const hrefFor = (state: Partial<ListingState>) => ({
    pathname: page.path,
    search: listingSearch(state),
  })
  // "Clear all filters" keeps the sort order, and goes back to the first page.
  const cleared = hrefFor({ sort })
  const empty = catalogue.total === 0
  const filtered = hasFilters({ ...filters, craft: [] })
  return (
    <div className={`${pageContainer} pt-4 pb-12 lg:pt-6`}>
      <PageBreadcrumb trail={trail} page={page} />
      <div className="mt-4 lg:grid lg:grid-cols-12 lg:items-end lg:gap-x-6">
        <h1 className="text-h1 lg:col-span-7">{page.name}</h1>
        {intro ? (
          <p className="mt-3 max-w-measure text-lead lg:col-span-5 lg:mt-0">{intro}</p>
        ) : null}
      </div>
      {empty && !filtered ? (
        // No count and no Sort over nothing: the empty state, and one way on.
        <div className="mt-8">
          <EmptyState
            heading="No pieces here right now"
            sentence="The pieces here have found homes, or the next batch hasn't arrived yet."
            action={
              <Link
                href={{ pathname: wayOn.path }}
                className={buttonVariants({ variant: "outline" })}
              >
                {wayOn.label}
              </Link>
            }
          />
        </div>
      ) : (
        // The listing is one plain HTML form with no method, so the browser sends it with GET: a
        // submit asks for this listing's own path with the form's fields as the query. Sort's
        // radios and the panel's checkboxes are its fields, so every state is an address, and the
        // form works with or without the page's scripts. A submit names no page, so a new sort
        // order or filter starts on the first one. Without scripts a submit loads the page afresh.
        // With them, the Sort pill asks the router for the same address (ADR 0058), and the filter
        // sheet's "Show pieces" for the address the listing's links write (ADR 0064). With the
        // panel, the form is a grid from 1,440 px: the panel in the first three columns, the
        // toolbar and the cards in the other nine. The toolbar's row is as tall as the toolbar, and
        // the cards' row takes the rest of the panel's height, so a short result keeps the toolbar
        // at the top.
        <form
          action={page.path}
          className={cn(
            "mt-8",
            panel && "xl:grid xl:grid-cols-12 xl:grid-rows-[auto_1fr] xl:gap-x-6"
          )}
        >
          {/* The batch is a field of the form too, so a sort or a tick keeps the batch's pieces. */}
          {batch ? <input type="hidden" name="batch" value={batch.handle} /> : null}
          <div
            className={cn(
              "flex flex-wrap items-center gap-x-4",
              panel ? "gap-y-5 xl:col-start-4 xl:col-end-13 xl:row-start-1" : "gap-y-3"
            )}
          >
            {/* The page's one status. It stays the same element when a sort changes the page,
                so a screen reader reads the new sort order out. The eye reads it on the pill. */}
            <p role="status" className="font-bold">
              {pieces(catalogue.total)}
              <span className="sr-only">{`, ${sortPhrase(sort)}`}</span>
            </p>
            {/* After the count and before the pills, so a keyboard meets the chips first. */}
            {chips.length > 0 ? (
              <FacetChips
                chips={chips}
                hrefFor={(chip) => hrefFor({ ...withoutChip(applied, chip), sort })}
                clearHref={empty ? null : cleared}
              />
            ) : null}
            {/* With the panel, Filters and Sort share a row above the count. On a phone each pill
                starts at half the row and is never narrower than its words, so the two sit side by
                side, or take a row each once Sort's words can't show whole in half (ADR 0062). From
                768 px they sit at the row's two ends. The row stays after the count in reading order. */}
            <div
              className={
                panel
                  ? "flex basis-full flex-wrap gap-2.5 max-xl:order-first max-md:*:min-w-fit max-md:*:grow max-md:*:basis-[calc(50%_-_--spacing(1.25))] md:justify-between xl:ml-auto xl:basis-auto"
                  : "ml-auto max-w-full"
              }
            >
              {panel ? (
                <Filters
                  applied={ticked}
                  sheet={{
                    groups,
                    path: page.path,
                    sort,
                    total: catalogue.total,
                    // The shop's line counts its pieces alone. A category's names it first.
                    context: sheetContext(scope.category === null ? null : page.name, scope.total),
                    category: scope.category,
                    batch: applied.batch,
                  }}
                />
              ) : null}
              <Sort sort={sort} path={page.path} />
            </div>
          </div>
          {panel ? (
            // A box keeps its tick in the browser when the router moves to another state of the
            // address, as the Back button does after a sort. So the panel is drawn afresh for each
            // state, and never shows a filter the address no longer applies. From 1,440 px its
            // island applies a tick at once, and puts the focus back on the new box (ADR 0066).
            <div className="xl:col-start-1 xl:col-end-4 xl:row-start-1 xl:row-end-3">
              <FacetPanelLive path={page.path} sort={sort} state={state}>
                <FacetPanel key={state} groups={groups} />
              </FacetPanelLive>
            </div>
          ) : null}
          <div className={cn("mt-8", panel && "xl:col-start-4 xl:col-end-13 xl:row-start-2")}>
            {empty ? (
              // The filters matched nothing: the chips above say which, and one action clears them.
              <EmptyState
                heading="No pieces match these filters"
                sentence={
                  chips.length > 0
                    ? "Remove a filter above, or clear them all."
                    : "Clear the filters to see every piece."
                }
                action={
                  <Link href={cleared} className={buttonVariants({ variant: "outline" })}>
                    Clear all filters
                  </Link>
                }
              />
            ) : (
              <>
                {/* The batch's chip already says when its pieces arrived, so its cards don't. */}
                <PieceGrid
                  pieces={batch ? catalogue.cards.map(withoutArrivalBadge) : catalogue.cards}
                  as="h2"
                  besidePanel={panel}
                />
                {catalogue.page_count > 1 ? (
                  <ListingPagination
                    page={catalogue.page}
                    pageCount={catalogue.page_count}
                    hrefFor={(to) => hrefFor({ ...applied, sort, page: to })}
                  />
                ) : null}
              </>
            )}
          </div>
        </form>
      )}
    </div>
  )
}
