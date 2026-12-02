import { listingSearch, parseListingParams, type SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"

import { sortPhrase } from "@/lib/copy"

// The canonical and robots rule for a listing, one decision over its path and its query. A listing
// with no parameter, or only a page, is the page search engines should hold, its page included.
// A listing with any other parameter (a filter, an order, a search, a tracking tag) points at its
// bare path and asks not to be indexed, so the stall is never indexed a dozen times over. Paths
// stay relative: the root layout's metadataBase makes them absolute. The old store's rule also
// covers a piece's page and its social card; those come with the search engines' lesson.

export type UrlRule = Readonly<{ canonical: string; index: boolean }>

export function urlRule(pathname: string, params: SearchParams): UrlRule {
  const keys = Object.keys(params).filter((key) => params[key] !== undefined)
  if (keys.every((key) => key === "page")) {
    const { page } = parseListingParams(params)
    return { canonical: `${pathname}${listingSearch({ page })}`, index: true }
  }
  return { canonical: pathname, index: false }
}

/**
 * A listing's metadata: its title, its description and the rule above. The title is the listing's
 * name, then the sort order when it isn't the newest first, then the page past the first: "All
 * pieces, sorted by price, low to high, page 2". The tab and the browser's history show it. A
 * screen reader hears the sort order from the count's status: Next.js's announcer reads the h1
 * after a sort, not the new title (ADR 0058).
 */
export function listingMetadata({
  name,
  description,
  path,
  params,
}: {
  name: string
  description: string
  path: string
  params: SearchParams
}): Metadata {
  const { sort, page } = parseListingParams(params)
  const rule = urlRule(path, params)
  const title = [
    name,
    sort === "newest" ? null : sortPhrase(sort),
    page > 1 ? `page ${page}` : null,
  ]
  return {
    title: title.filter(Boolean).join(", "),
    description,
    alternates: { canonical: rule.canonical },
    robots: { index: rule.index, follow: true },
  }
}
