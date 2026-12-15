import { craftByHandle, parseListingParams, parseSearchTerm } from "@artisankatha/shared"

import { readCategory } from "@/lib/data/category"
import { readCatalog } from "@/lib/data/pieces"
import { scopeQuery, showPiecesLabel, type ListingCount, type ListingScope } from "@/lib/listing"
import { reportFailure } from "@/lib/report"

/**
 * What the address counts within: a category, a craft, a search, or the whole stall when it names
 * none. Null for a category or a craft that has no page, and for a search with no term: a made-up
 * or Private handle costs the catalogue no read.
 */
async function scopeOf(search: URLSearchParams): Promise<ListingScope | null> {
  if (search.has("q")) {
    const term = parseSearchTerm({ q: search.getAll("q") })
    return term === null ? null : { kind: "search", term }
  }
  const craft = search.get("in_craft")
  if (craft !== null) return craftByHandle(craft) ? { kind: "craft", handle: craft } : null
  const handle = search.get("category")
  if (handle === null) return { kind: "stall" }
  const category = await readCategory(handle)
  return category && { kind: "category", handle: category.handle }
}

/**
 * GET /api/listing-count (ADR 0065): how many pieces the filter sheet's ticks would show. The sheet
 * sends the listing's category, craft or search and its batch, if it has them, and its ticks. The
 * route counts them with the read the page draws with, GET /store/catalog through the cached
 * readCatalog (ADR 0110), so the number is the count the page shows once the ticks apply, and the
 * button's words for it name the item type: "Show 9 diaries". The browser never asks Medusa. A
 * category or a craft with no page gets 404, and no piece is read. A read that fails gets 503,
 * logged under a fixed label, and the sheet keeps a button that still applies the ticks.
 */
export async function GET(request: Request): Promise<Response> {
  const search = new URL(request.url).searchParams
  // The same reading as a page's address: each value once, and a blank one dropped.
  const { craft, type, price, batch } = parseListingParams({
    craft: search.getAll("craft"),
    type: search.getAll("type"),
    price: search.getAll("price"),
    batch: search.getAll("batch"),
  })
  try {
    const scope = await scopeOf(search)
    if (!scope) return new Response(null, { status: 404 })
    // A craft's page offers no craft to tick, so none its address names counts.
    const crafts = scope.kind === "craft" ? [] : craft
    const answer = await readCatalog({ ...scopeQuery(scope), batch, craft: crafts, type, price })
    const body: ListingCount = { total: answer.total, label: showPiecesLabel(answer, { type }) }
    // A count must match the stall as it is now, so no browser or proxy keeps an old one.
    return Response.json(body, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    reportFailure("listing_count_failed", error)
    return new Response(null, { status: 503 })
  }
}
