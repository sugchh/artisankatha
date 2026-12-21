import {
  hasFilters,
  parseListingParams,
  parseSearchTerm,
  type SearchParams,
} from "@artisankatha/shared"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"

import { SearchNoMatch, SearchResults, SearchStart } from "@/components/listing/search-page"
import { TypeRail } from "@/components/listing/type-rail"
import { readLiveCraftRows } from "@/lib/crafts"
import { readCatalog } from "@/lib/data/pieces"
import { hasPage, scopeQuery } from "@/lib/listing"
import { cancelSearchHref } from "@/lib/search"
import { searchMetadata } from "@/lib/seo/canonical"

type Props = Readonly<{ searchParams: Promise<SearchParams> }>

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return searchMetadata(parseSearchTerm(await searchParams))
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/**
 * Search: the start before a term, and then a listing scoped to it, under the Shop by type rail, in
 * the sort order and with the filters its address asks for, 24 to a page. The whole stall's answer
 * is read beside the search's own: the rail's types, the crafts to browse and the field's count are
 * its.
 */
export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams
  const term = parseSearchTerm(params)
  if (term === null) {
    const [stall, request] = await Promise.all([readCatalog(), headers()])
    return (
      <SearchStart
        types={stall.facets.type}
        crafts={await readLiveCraftRows(stall)}
        count={stall.total}
        cancel={cancelSearchHref(request.get("referer"), request.get("host"))}
      />
    )
  }
  const state = parseListingParams(params)
  const scope = { kind: "search", term } as const
  const [catalogue, stall] = await Promise.all([
    readCatalog({ ...state, ...scopeQuery(scope) }),
    readCatalog(),
  ])
  if (!hasPage(catalogue)) notFound()
  const whole = hasFilters(state) ? await readCatalog(scopeQuery(scope)) : catalogue
  return (
    <>
      {/* A search opens at the top of the page. Next.js leaves the scroll alone while the new
          page's first element is on the screen, and under the header it still is for a shopper a
          little way down. This one stands at the document's top. */}
      <span className="absolute top-0" />
      {/* Each tile leads to the whole shop's listing of its type, so none is this page. */}
      <TypeRail types={stall.facets.type} marked={null} />
      {whole.total === 0 ? (
        <SearchNoMatch
          term={term}
          suggestion={whole.did_you_mean}
          crafts={await readLiveCraftRows(stall)}
          count={stall.total}
        />
      ) : (
        <SearchResults
          term={term}
          filters={state}
          sort={state.sort}
          catalogue={catalogue}
          whole={whole}
          count={stall.total}
        />
      )}
    </>
  )
}
