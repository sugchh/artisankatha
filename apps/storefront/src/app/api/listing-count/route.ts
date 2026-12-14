import { parseListingParams } from "@artisankatha/shared"

import type { ListingQuery } from "@/lib/catalogue"
import { readCategory } from "@/lib/data/category"
import { readCatalog } from "@/lib/data/pieces"
import type { ListingCount } from "@/lib/listing"
import { reportFailure } from "@/lib/report"

/**
 * GET /api/listing-count (ADR 0065): how many pieces the filter sheet's ticks would show. The sheet
 * sends the listing's category and its batch, if it has them, and its ticks. The route counts them
 * with the read the page draws with, GET /store/catalog through the cached readCatalog (ADR 0110),
 * so the number is the count the page shows once the ticks apply. The browser never asks Medusa. A category with
 * no page gets 404, and no piece is read. A read that fails gets 503, logged under a fixed label,
 * and the sheet keeps a button that still applies the ticks.
 */
export async function GET(request: Request): Promise<Response> {
  const search = new URL(request.url).searchParams
  const handle = search.get("category")
  // The same reading as a page's address: each value once, and a blank one dropped.
  const { type, price, batch } = parseListingParams({
    type: search.getAll("type"),
    price: search.getAll("price"),
    batch: search.getAll("batch"),
  })
  try {
    // A category counts only when it has a page: Medusa lists it, and the operator keeps it
    // public. So a made-up or Private handle costs the catalogue no read.
    const category = handle === null ? null : await readCategory(handle)
    if (handle !== null && category === null) return new Response(null, { status: 404 })
    const query: ListingQuery =
      category === null ? { batch, type, price } : { category: category.handle, batch, type, price }
    const { total } = await readCatalog(query)
    const body: ListingCount = { total }
    // A count must match the stall as it is now, so no browser or proxy keeps an old one.
    return Response.json(body, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    reportFailure("listing_count_failed", error)
    return new Response(null, { status: 503 })
  }
}
