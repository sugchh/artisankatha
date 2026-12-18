import { craftByHandle, parseSearchTerm, pieceNoun, pieces, type Craft } from "@artisankatha/shared"
import type { UrlObject } from "node:url"

import { listInWords } from "@/lib/copy"
import { TO_CRAFTS, outsideFilters, type Counted, type EndPanelCopy } from "@/lib/listing"

// The search page's own rules, as pure functions over the catalogue's answer, the stall's crafts
// and the request. A search is a listing scoped to its term, so every other rule is the listing's
// (lib/listing.ts).

/** The search page's address, which every search form asks with its term as `q`. */
export const SEARCH_PATH = "/search"

/**
 * The line beside Sort over a search's pieces: the crafts they come from, in the stall's order,
 * "From Kantha and Dokra.", or "All from Sabai." when several are all of one craft. It names crafts
 * and no place, which the registry records for the tradition and not for a piece. Under filters the
 * craft facet counts each craft as if its own filter were off, so the line is left out.
 */
export function searchResultsLine(
  { facets, total }: Readonly<{ facets: Pick<Counted["facets"], "craft">; total: number }>,
  filtered: boolean
): string | null {
  if (filtered) return null
  const found = facets.craft.filter(({ count }) => count > 0)
  const names = found.flatMap(({ key }) => craftByHandle(key)?.name ?? [])
  if (names.length === 0) return null
  if (names.length === 1 && total > 1) return `All from ${names[0]}.`
  return `From ${listInWords(names)}.`
}

/**
 * A search's end panel (DESIGN.md): under filters, how many of the pieces it found they leave out,
 * and the way to all of them; otherwise that these are all of them, and the way to every craft.
 */
export function searchEndPanel({
  term,
  outside,
  total,
}: {
  term: string
  /** How many of the pieces found the filters leave out. */
  outside: number
  /** How many pieces the search finds before any filter. */
  total: number
}): EndPanelCopy {
  const quoted = `"${term}"`
  if (outside > 0) {
    return outsideFilters({
      noun: "piece",
      outside,
      which: `${pieceNoun(outside)} for ${quoted}`,
      all: `${pieces(total)} for ${quoted}`,
    })
  }
  return { title: `That's every piece for ${quoted}`, line: null, action: TO_CRAFTS }
}

const HOME: UrlObject = { pathname: "/" }

/**
 * Where Cancel leads from a phone's search: back to the page of the store that the shopper came
 * from. The browser names that page in the request's Referer, with its path only when it is the
 * store's own (Referrer-Policy, lib/security-headers.ts), so a plain link goes back with no script.
 * Home when the page is unknown, another site's, or the search itself with nothing searched. So is
 * a path that doesn't open with one slash alone: after two, a browser reads another site.
 */
export function cancelSearchHref(referer: string | null, host: string | null): UrlObject {
  if (referer === null || host === null || !URL.canParse(referer)) return HOME
  const from = new URL(referer)
  if (from.host !== host || !/^\/(?!\/)/.test(from.pathname)) return HOME
  const searched = parseSearchTerm({ q: from.searchParams.getAll("q") })
  if (from.pathname === SEARCH_PATH && searched === null) return HOME
  return { pathname: from.pathname, search: from.search }
}

/** What a search covers, as the search page says it before a search and over one with no match. */
export const SEARCH_COVERS = "Search looks at piece names, crafts, item types and districts."

/** How many crafts a search with no match names as words to try. */
const EXAMPLES = 2

const DISJUNCTION = new Intl.ListFormat("en-IN", { type: "disjunction" })

/**
 * What a search with no match says next: what a search covers, then one word to try, "Try one word,
 * like Kantha or Dokra." The examples are the stall's first crafts with a name of one word, so it
 * never names one the stall doesn't sell. With none it is the first sentence alone.
 */
export function searchNoMatchLine(crafts: readonly Pick<Craft, "name">[]): string {
  const words = crafts.map(({ name }) => name).filter((name) => !name.includes(" "))
  const examples = words.slice(0, EXAMPLES)
  if (examples.length === 0) return SEARCH_COVERS
  return `${SEARCH_COVERS} Try one word, like ${DISJUNCTION.format(examples)}.`
}
