import {
  listingSearch,
  type CatalogSort,
  type FacetKey,
  type ListingState,
} from "@artisankatha/shared"
import Link from "next/link"
import type { ComponentProps, ReactNode } from "react"

import { EmptyState } from "@/components/feedback/empty-state"
import type { Crumb } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { PageHead } from "@/components/layout/page-head"
import { FacetChips } from "@/components/listing/facet-chips"
import { FacetPanel } from "@/components/listing/facet-panel"
import { FacetPanelLive } from "@/components/listing/facet-panel-live"
import { Filters } from "@/components/listing/filters"
import { ListingPagination } from "@/components/listing/listing-pagination"
import { ScopeEmpty, type WayOn } from "@/components/listing/scope-empty"
import { Sort } from "@/components/listing/sort"
import { PieceGrid } from "@/components/piece/piece-card"
import { buttonVariants } from "@/components/ui/button-variants"
import type { Listing } from "@/lib/catalogue"
import { sortPhrase } from "@/lib/copy"
import { pageContainer } from "@/lib/layout"
import {
  appliedFilterCount,
  listingCount,
  listingHref,
  listingView,
  sheetContext,
  showPiecesLabel,
  showsFacetPanel,
  withoutChip,
  type ListingScope,
  type ListingView,
} from "@/lib/listing"
import { withoutArrivalBadge, type Piece } from "@/lib/piece"
import { cn } from "@/lib/utils"

/** A listing before any filter: what it holds, which the filter sheet counts within, and how many. */
type CountedScope = ListingScope & Readonly<{ total: number }>

/**
 * A listing as a page: the shop, and each kind of piece. The trail, then the listing's name as the
 * h1, with the operator's sentence about it when there is one: under the h1, and beside it from
 * 1,024 px. Then the listing itself. Each page file reads its own catalogue and hands it over, so
 * this part reads nothing.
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
  /** This listing: its name heads the page, and its path is the listing's. */
  page: Crumb
  /** A sentence under the name. Only a category has one, and only when the operator wrote it. */
  intro?: string | null
  /** The values the address filters by, and its batch. */
  filters: Pick<ListingState, FacetKey | "batch">
  /** The sort order the cards are in. */
  sort: CatalogSort
  catalogue: Listing
  scope: CountedScope
  /** Where a listing with no pieces and no filter sends the shopper. */
  wayOn: WayOn
}) {
  const view = listingView({ path: page.path, filters, sort, catalogue })
  const { cards } = catalogue
  return (
    <div className={`${pageContainer} pt-4 pb-12 lg:pt-6`}>
      <PageBreadcrumb trail={trail} page={page} />
      <PageHead name={page.name} intro={intro} />
      <div className="mt-8">
        {view.bare ? (
          // No count and no Sort over nothing: the empty state, and one way on.
          <ScopeEmpty wayOn={wayOn} />
        ) : (
          <ListingForm
            view={view}
            catalogue={catalogue}
            scope={scope}
            // The shop's line in the filter sheet counts its pieces alone. A category's names it.
            name={scope.kind === "stall" ? null : page.name}
            count={listingCount(catalogue, view.applied)}
            // The batch's chip says when its pieces arrived, so their cards don't.
            cards={view.batch ? cards.map(withoutArrivalBadge) : cards}
            as="h2"
          />
        )}
      </div>
    </div>
  )
}

/**
 * The listing: one form that holds the toolbar with the count, the chips, Filters and Sort, the
 * facet panel, the cards and the pages. It stands under the shop's and a category's h1, and is a
 * section of a craft's page (craft-pieces.tsx). What differs between them comes in from the page:
 * the count, the cards and what follows them.
 */
export function ListingForm({
  view,
  catalogue,
  scope,
  name,
  count,
  countFirst = false,
  cards,
  as,
  photoFetch,
  children,
}: {
  view: ListingView
  catalogue: Listing
  scope: CountedScope
  /** What the filter sheet's line names the listing. Null for the shop, whose line only counts. */
  name: string | null
  /** How many pieces match, in words or as the heading they stand under. */
  count: ReactNode
  /**
   * Whether the count stands over Filters and Sort below 1,440 px, as the heading of the section
   * does. Under a page's h1 it stands below them, by the cards (ADR 0062).
   */
  countFirst?: boolean
  /** The page's cards, without what the page already says of them. */
  cards: readonly Piece[]
  /** The level of the cards' names, one under the heading they stand under. */
  as: "h2" | "h3"
  /** When each card fetches its photograph: by default as a grid that opens in the first screen. */
  photoFetch?: ComponentProps<typeof PieceGrid>["photoFetch"]
  /** What follows the cards and the pages. */
  children?: ReactNode
}) {
  const { path, sort, groups, batch, applied, chips, cleared } = view
  const ticked = appliedFilterCount(groups)
  const panel = showsFacetPanel(ticked, catalogue.total)
  // The state the address asks for. The panel is drawn afresh for each one.
  const state = listingSearch({ ...applied, sort, page: catalogue.page })
  const hrefFor = (state: Partial<ListingState>) => listingHref(path, state)
  const empty = catalogue.total === 0
  return (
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
      action={path}
      className={panel ? "xl:grid xl:grid-cols-12 xl:grid-rows-[auto_1fr] xl:gap-x-6" : undefined}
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
        <div
          role="status"
          className={cn("font-bold", panel && countFirst && "max-xl:order-first max-xl:basis-full")}
        >
          {count}
          <span className="sr-only">{`, ${sortPhrase(sort)}`}</span>
        </div>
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
                path,
                sort,
                count: {
                  total: catalogue.total,
                  label: showPiecesLabel(catalogue, applied),
                },
                context: sheetContext(name, scope.total),
                scope,
                batch: applied.batch,
              }}
            />
          ) : null}
          <Sort sort={sort} path={path} />
        </div>
      </div>
      {panel ? (
        // A box keeps its tick in the browser when the router moves to another state of the
        // address, as the Back button does after a sort. So the panel is drawn afresh for each
        // state, and never shows a filter the address no longer applies. From 1,440 px its
        // island applies a tick at once, and puts the focus back on the new box (ADR 0066).
        <div className="xl:col-start-1 xl:col-end-4 xl:row-start-1 xl:row-end-3">
          <FacetPanelLive path={path} sort={sort} state={state}>
            <FacetPanel key={state} groups={groups} />
          </FacetPanelLive>
        </div>
      ) : null}
      <div className={cn("mt-8", panel && "xl:col-start-4 xl:col-end-13 xl:row-start-2")}>
        {empty ? (
          // The filters matched nothing: the chips above say which, and one action clears them.
          <EmptyState
            as={as}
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
            <PieceGrid pieces={cards} as={as} besidePanel={panel} photoFetch={photoFetch} />
            {catalogue.page_count > 1 ? (
              <ListingPagination
                page={catalogue.page}
                pageCount={catalogue.page_count}
                hrefFor={(to) => hrefFor({ ...applied, sort, page: to })}
              />
            ) : null}
            {children}
          </>
        )}
      </div>
    </form>
  )
}
