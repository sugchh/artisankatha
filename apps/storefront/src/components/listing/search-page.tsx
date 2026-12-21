import {
  BUSINESS,
  hasFilters,
  listingSearch,
  pieces,
  whatsAppHref,
  type CatalogSort,
  type FacetKey,
  type ListingState,
} from "@artisankatha/shared"
import { randomUUID } from "node:crypto"
import Link from "next/link"
import type { ReactNode } from "react"
import type { UrlObject } from "node:url"

import { ChalkAside } from "@/components/editorial/chalk-aside"
import { CraftPills } from "@/components/editorial/craft-pills"
import { CraftTiles } from "@/components/editorial/craft-tiles"
import { SearchField } from "@/components/layout/search-field"
import { ListingForm, type WholeListing } from "@/components/listing/listing-page"
import { SearchLandingForm } from "@/components/listing/search-landing-form"
import { TypeRail } from "@/components/listing/type-rail"
import type { TileType } from "@/components/listing/type-tile"
import type { Listing } from "@/lib/catalogue"
import { SEARCH_THE_STALL, searchHint } from "@/lib/copy"
import type { CraftRow } from "@/lib/crafts"
import { pageContainer, tallLink } from "@/lib/layout"
import { listingView } from "@/lib/listing"
import { withoutArrivalBadge } from "@/lib/piece"
import {
  SEARCH_COVERS,
  SEARCH_PATH,
  searchEndPanel,
  searchNoMatchLine,
  searchResultsLine,
} from "@/lib/search"

// The search page's three states (DESIGN.md, Search page): the start, before a search; the results,
// a listing scoped to the term; and a search with no match. Each has the page's own field, so a
// shopper corrects a term without typing it again. The page file reads the catalogue and hands it
// over, so nothing here reads. `count` is everywhere the whole stall's, for the field's hint.

const pageFrame = `${pageContainer} pt-4 pb-12 lg:pt-6`

/**
 * The page's own search field: across the column on a phone, and at the measure from 768 px. Enter
 * searches, so it has no button. The header's form is on the page too from 1,024 px, so this
 * landmark has a name of its own. Before a search it takes the focus as the page opens. Over
 * results it leaves the focus alone, since the shopper is there to read them.
 */
function SearchPageForm({
  term,
  count,
  children,
}: {
  term: string | null
  count: number
  /** What follows the field in its row: a phone's Cancel. */
  children?: ReactNode
}) {
  return (
    <search aria-label={SEARCH_THE_STALL}>
      {/* With the text enlarged on a phone, Cancel goes under the field, which keeps room for a
          word. */}
      <SearchLandingForm action={SEARCH_PATH} className="flex flex-wrap items-center gap-2">
        <SearchField
          // A search changes the term with no new document, and so does "Did you mean", so the
          // field is drawn afresh for it.
          key={term}
          id="search-page-field"
          height="page"
          className="min-w-0 grow basis-48 md:max-w-measure"
          placeholder={searchHint(count)}
          defaultValue={term ?? undefined}
          autoFocus={term === null}
        />
        {children}
      </SearchLandingForm>
    </search>
  )
}

/**
 * A search's term in a heading, on haldi-soft. A wrapped term has its colour and corners on each
 * line.
 */
function Term({ term }: { term: string }) {
  return <span className="rounded-thumb bg-haldi-soft box-decoration-clone px-3">{term}</span>
}

/** The crafts to browse, before a search and in place of one with no match. */
function BrowseByCraft({
  heading,
  className,
  children,
}: {
  heading: "text-h2" | "text-h3"
  className: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby="browse-crafts-heading" className={className}>
      <h2 id="browse-crafts-heading" className={heading}>
        Browse by craft
      </h2>
      {children}
    </section>
  )
}

/**
 * The start, before a search. From 768 px it is a page under the header. On a phone it covers the
 * screen, with the header and the footer invisible under it (lib/layout.ts, UNDER_SEARCH_START), so
 * a phone gets the full-screen search it expects and Back works as on any page. Shop by type heads
 * it from 768 px and closes it on a phone. It is written once for each place and a width shows one,
 * so the focus always moves as the eye does.
 *
 * Next.js keeps a page the shopper left, hidden, and would show the same field again without the
 * focus. So the start has a new key each time the server draws it, and its field takes the focus.
 */
export function SearchStart({
  types,
  crafts,
  count,
  cancel,
}: {
  types: readonly TileType[]
  crafts: readonly CraftRow[]
  count: number
  /** Where Cancel leads: the page the shopper came from. */
  cancel: UrlObject
}) {
  return (
    <div
      key={randomUUID()}
      data-search-start=""
      className="max-md:fixed max-md:inset-0 max-md:z-10 max-md:overflow-y-auto max-md:overscroll-contain max-md:bg-cotton"
    >
      <TypeRail types={types} marked={null} className="max-md:hidden" />
      <div className={`${pageContainer} pt-3 md:pt-4 md:pb-12 lg:pt-6`}>
        <h1 className="text-h1 max-md:sr-only">{SEARCH_THE_STALL}</h1>
        <div className="md:mt-6">
          <SearchPageForm term={null} count={count}>
            <Link
              href={cancel}
              className="-mr-2 inline-flex min-h-11 items-center rounded-pill px-2 font-bold text-kajal no-underline hover:underline md:hidden"
            >
              Cancel
            </Link>
          </SearchPageForm>
        </div>
        {crafts.length > 0 ? (
          <BrowseByCraft heading="text-h3" className="mt-6 md:mt-12">
            <CraftPills rows={crafts} className="mt-4" />
          </BrowseByCraft>
        ) : null}
        <p className="mt-6 max-w-measure text-small text-dust">
          {SEARCH_COVERS} {/* A touch keyboard's key says Search, at any width. */}
          <span className="not-pointer-coarse:hidden">
            Press Search on the keyboard to see what matches.
          </span>
          <span className="pointer-coarse:hidden">Press Enter to see what matches.</span>
        </p>
      </div>
      <TypeRail types={types} marked={null} className="pb-6 md:hidden" />
    </div>
  )
}

/**
 * The results: how many pieces hold every word of the term, then the listing, which keeps the term.
 */
export function SearchResults({
  term,
  filters,
  sort,
  catalogue,
  whole,
  count,
}: {
  term: string
  /** The values the address filters by, and its batch. */
  filters: Pick<ListingState, FacetKey | "batch">
  sort: CatalogSort
  catalogue: Listing
  /** What the search finds with no filter. */
  whole: WholeListing
  count: number
}) {
  const scope = { kind: "search", term } as const
  const view = listingView({ path: SEARCH_PATH, scope, filters, sort, catalogue })
  const { cards } = catalogue
  const found = pieces(catalogue.total)
  return (
    <div className={pageFrame}>
      <SearchPageForm term={term} count={count} />
      <h1 className="mt-8 text-h1 wrap-anywhere">
        {found} for <Term term={term} />
      </h1>
      <div className="mt-4">
        <ListingForm
          view={view}
          catalogue={catalogue}
          whole={whole}
          name={`"${term}"`}
          count={found}
          line={searchResultsLine(catalogue, hasFilters(filters))}
          cards={view.batch ? cards.map(withoutArrivalBadge) : cards}
          as="h2"
          end={searchEndPanel({
            term,
            outside: whole.total - catalogue.total,
            total: whole.total,
          })}
        />
      </div>
    </div>
  )
}

/**
 * A search with no match. It has no count and no Sort, since there is nothing to count or to sort.
 */
export function SearchNoMatch({
  term,
  suggestion,
  crafts,
  count,
}: {
  term: string
  /** The craft the shopper probably meant, by its name. */
  suggestion: string | null
  crafts: readonly CraftRow[]
  count: number
}) {
  return (
    <div className={pageFrame}>
      <SearchPageForm term={term} count={count} />
      <div className="mt-8 lg:mt-12">
        <ChalkAside state="searchNoMatch" />
        <h1 className="mt-2 text-h1 wrap-anywhere">
          Nothing in the stall matches <Term term={term} />
        </h1>
        {suggestion === null ? null : (
          <p className="mt-4 text-lead lg:mt-6">
            Did you mean{" "}
            <Link
              href={{ pathname: SEARCH_PATH, search: listingSearch({}, suggestion) }}
              className={`${tallLink} font-bold`}
            >
              {suggestion}
            </Link>
            ?
          </p>
        )}
        <p className="mt-4 max-w-measure text-dust lg:mt-6">
          {searchNoMatchLine(crafts.map(({ craft }) => craft))}
        </p>
        <p className="mt-2 max-w-measure text-dust">
          <a href={whatsAppHref(BUSINESS.support.whatsapp)} className={tallLink}>
            Tell us on WhatsApp
          </a>{" "}
          what you are looking for.
        </p>
      </div>
      {crafts.length > 0 ? (
        <BrowseByCraft heading="text-h2" className="mt-12 lg:mt-16">
          <CraftTiles rows={crafts} className="mt-6 hidden md:grid lg:mt-8" />
          <CraftPills rows={crafts} className="mt-4 md:hidden" />
        </BrowseByCraft>
      ) : null}
    </div>
  )
}
