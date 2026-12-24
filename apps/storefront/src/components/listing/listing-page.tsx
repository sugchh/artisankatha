import { randomUUID } from "node:crypto"

import {
  listingSearch,
  type CatalogSort,
  type FacetKey,
  type ListingState,
} from "@artisankatha/shared"
import Link from "next/link"
import type { ComponentProps, ReactNode } from "react"

import { EmptyState } from "@/components/feedback/empty-state"
import { CRUMBS, type Crumb } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { PageHead } from "@/components/layout/page-head"
import { EndPanel } from "@/components/listing/end-panel"
import { FacetChips } from "@/components/listing/facet-chips"
import { FacetPanel } from "@/components/listing/facet-panel"
import { FacetPanelLive } from "@/components/listing/facet-panel-live"
import { Filters } from "@/components/listing/filters"
import { KeepPlace } from "@/components/listing/keep-place"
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
  listingEndPanel,
  listingHref,
  listingNoun,
  listingView,
  sheetContext,
  showPiecesLabel,
  showsFacetPanel,
  termOf,
  withoutChip,
  type EndPanelCopy,
  type ListingScope,
  type ListingView,
} from "@/lib/listing"
import { withoutArrivalBadge, type Piece } from "@/lib/piece"
import { cn } from "@/lib/utils"

/**
 * The same listing with no filter: how many pieces it holds, which tells how many the filters leave
 * out, and the newest of them, for a page whose filters leave none.
 */
export type WholeListing = Pick<Listing, "total" | "cards">

/** Where an end panel's action leads, apart from the listing with its filters cleared. */
const END_PANEL_HREFS = {
  crafts: { pathname: CRUMBS.crafts.path },
  shop: { pathname: CRUMBS.shop.path },
} as const

/**
 * The cards' heading, one level under the listing's, and the newest pieces' one level under that.
 */
const ONE_BELOW = { h2: "h3", h3: "h4" } as const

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
  whole,
  stall,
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
  whole: WholeListing
  /** The whole stall, which the end panel leads on to. */
  stall: Pick<Listing, "total" | "facets">
  scope: ListingScope
  /** Where a listing with no pieces and no filter sends the shopper. */
  wayOn: WayOn
}) {
  const view = listingView({ path: page.path, scope, filters, sort, catalogue })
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
            whole={whole}
            // The shop's line in the filter sheet counts its pieces alone. A category's names it.
            name={scope.kind === "stall" ? null : page.name}
            count={listingCount(catalogue, view.applied)}
            // The batch's chip says when its pieces arrived, so their cards don't.
            cards={view.batch ? cards.map(withoutArrivalBadge) : cards}
            as="h2"
            end={listingEndPanel({
              category: scope.kind === "category" ? page.name : null,
              outside: whole.total - catalogue.total,
              total: whole.total,
              store: stall.total,
              crafts: stall.facets.craft.map(({ label }) => label),
              noun: listingNoun(catalogue, view.applied, 1),
            })}
          />
        )}
      </div>
    </div>
  )
}

/**
 * The listing: one form that holds the toolbar with the count, the chips, Filters and Sort, the
 * facet panel, the cards and the pages, then the end panel after the last of them. It stands under
 * the h1 of the shop, of a category and of a search (search-page.tsx), and is a section of a
 * craft's page (craft-pieces.tsx). What differs between them comes in from the page: the count, the
 * cards and the end panel's words.
 */
export function ListingForm({
  view,
  catalogue,
  whole,
  name,
  count,
  countFirst = false,
  line,
  cards,
  as,
  photoFetch,
  end,
}: {
  view: ListingView
  catalogue: Listing
  whole: WholeListing
  /** What the filter sheet's line names the listing. Null for the shop, whose line only counts. */
  name: string | null
  /** How many pieces match, in words or as the heading they stand under. */
  count: ReactNode
  /**
   * Whether the count stands over Filters and Sort below 1,440 px, as the heading of the section
   * does. Under a page's h1 it stands below them, by the cards (ADR 0062).
   */
  countFirst?: boolean
  /** What a search says beside Sort: the crafts its pieces come from. */
  line?: string | null
  /** The page's cards, without what the page already says of them. */
  cards: readonly Piece[]
  /** The level of the cards' names, one under the heading they stand under. */
  as: "h2" | "h3"
  /** When each card fetches its photograph: by default as a grid that opens in the first screen. */
  photoFetch?: ComponentProps<typeof PieceGrid>["photoFetch"]
  /** What the panel after the listing's last piece says. */
  end: EndPanelCopy
}) {
  const { path, scope, sort, groups, batch, applied, chips, cleared } = view
  const term = termOf(scope)
  const ticked = appliedFilterCount(groups)
  const panel = showsFacetPanel(ticked, catalogue.total)
  // The state the address asks for. The panel is drawn afresh for each one.
  const state = listingSearch({ ...applied, sort, page: catalogue.page }, term)
  const hrefFor = (state: Partial<ListingState>) => listingHref(path, state, term)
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
      <KeepPlace key={randomUUID()} />
      {/* A search's term and the batch are fields of the form too, so a sort or a tick keeps the
          search's or the batch's pieces. */}
      {term === undefined ? null : <input type="hidden" name="q" value={term} />}
      {batch ? <input type="hidden" name="batch" value={batch.handle} /> : null}
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-4",
          panel ? "gap-y-5 xl:col-start-4 xl:col-end-13 xl:row-start-1" : "gap-y-3"
        )}
      >
        {/* The page's one status. A search's h1 shows the count, so there it is a screen
            reader's alone. It stays the same element when a sort changes the page, so a screen
            reader reads the new sort order out. The eye reads it on the pill. */}
        <div
          role="status"
          className={cn(
            term === undefined ? "font-bold" : "sr-only",
            panel && countFirst && "max-xl:order-first max-xl:basis-full"
          )}
        >
          {count}
          <span className="sr-only">{`, ${sortPhrase(sort)}`}</span>
        </div>
        {line ? <p className="min-w-0 flex-[1_1_8rem] text-dust">{line}</p> : null}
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
                context: sheetContext(name, whole.total),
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
          // Then the listing's newest pieces, so the page never ends on an empty panel.
          <>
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
            <NewestPieces pieces={whole.cards} as={as} besidePanel={panel} />
          </>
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
            {catalogue.page < catalogue.page_count ? null : (
              <EndPanel
                copy={end}
                href={end.action.to === "clear" ? cleared : END_PANEL_HREFS[end.action.to]}
              />
            )}
          </>
        )}
      </div>
    </form>
  )
}

/** How many of the newest pieces stand under an empty result: one row from 768 px. */
const NEWEST = 4

/** The newest of these pieces as one row, under an empty result. Nothing when there are none. */
function NewestPieces({
  pieces,
  as: Heading,
  besidePanel,
}: {
  pieces: readonly Piece[]
  as: "h2" | "h3"
  besidePanel: boolean
}) {
  if (pieces.length === 0) return null
  return (
    <section aria-labelledby="newest-heading" className="mt-12">
      <Heading id="newest-heading" className="text-h3">
        Newest pieces
      </Heading>
      <PieceGrid
        pieces={pieces.slice(0, NEWEST)}
        as={ONE_BELOW[Heading]}
        layout="four"
        besidePanel={besidePanel}
        photoFetch={() => "lazy"}
        className="mt-6"
      />
    </section>
  )
}
