import type { MetadataRoute } from "next"

import { isHandle } from "@/lib/piece"
import { absoluteUrl } from "@/lib/seo/canonical"

// The one sitemap and the robots file, as plain functions over what the cached reads return, so
// the rules are tested without a backend. The sitemap lists the home, the shop, every category a
// shopper may see and every piece in the stall, each by a handle a page answers for: Medusa takes
// any text as a handle, and one with an "&" would break the file's XML. It names no dates: the stall keeps no date of a
// piece's last change, and a made-up date is worse than none. The store's own catalogue brings
// each piece's date, and leaves a sold piece out, in slice 28 (ADR 0104).

export type SitemapInput = Readonly<{
  pieces: readonly Readonly<{ handle: string }>[]
  categories: readonly Readonly<{ handle: string }>[]
}>

export function sitemapFor(origin: string, input: SitemapInput): MetadataRoute.Sitemap {
  const entry = (path: string) => ({ url: absoluteUrl(origin, path) })
  const handles = (rows: SitemapInput["pieces"]) =>
    rows.map(({ handle }) => handle).filter(isHandle)
  return [
    entry("/"),
    entry("/shop"),
    ...handles(input.categories).map((handle) => entry(`/shop/${handle}`)),
    ...handles(input.pieces).map((handle) => entry(`/products/${handle}`)),
  ]
}

// What robots keeps out: the bag, the checkout, the order pages, the search and the route
// handlers. The order pages and /api are prefixes over several routes. The search page comes in
// slice 42; its line is here from the first robots file, so no crawler ever lists it.
const DISALLOW = ["/bag", "/checkout", "/order", "/search", "/api"]

export function robotsFor(origin: string): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: DISALLOW },
    sitemap: absoluteUrl(origin, "/sitemap.xml"),
  }
}
