import type { AvailabilityState } from "@artisankatha/shared"
import type { MetadataRoute } from "next"

import { ABOUT_US, HELP, POLICY_MENU } from "@/components/layout/navigation"
import { isHandle } from "@/lib/piece"
import { absoluteUrl } from "@/lib/seo/canonical"

// The one sitemap and the robots file, as plain functions over what the cached reads return, so the
// rules are tested without a backend. The sitemap lists the home, the shop, the crafts index, Help,
// the policies and About, every category a shopper may see, every craft with a page of its own and
// every piece the shop lists, each by a handle a page answers for: Medusa takes any text as a
// handle, and one with an "&" would break the file's XML. A sold piece stays out, as the old store
// leaves it out: the shop doesn't list one, and this rule holds whatever read feeds it. A reserved
// or made-to-order piece can still be bought, so it stays. The file names no dates (ADR 0104).

export type SitemapInput = Readonly<{
  pieces: readonly Readonly<{ handle: string; availability?: AvailabilityState }>[]
  categories: readonly Readonly<{ handle: string }>[]
  crafts: readonly Readonly<{ handle: string }>[]
}>

export function sitemapFor(origin: string, input: SitemapInput): MetadataRoute.Sitemap {
  const entry = (path: string) => ({ url: absoluteUrl(origin, path) })
  const handles = (rows: readonly Readonly<{ handle: string }>[]) =>
    rows.map(({ handle }) => handle).filter(isHandle)
  const listed = input.pieces.filter(({ availability }) => availability !== "sold_out")
  return [
    entry("/"),
    entry("/shop"),
    entry("/crafts"),
    ...[HELP, ...POLICY_MENU, ABOUT_US].map(({ href }) => entry(String(href.pathname))),
    ...handles(input.categories).map((handle) => entry(`/shop/${handle}`)),
    ...handles(input.crafts).map((handle) => entry(`/crafts/${handle}`)),
    ...handles(listed).map((handle) => entry(`/products/${handle}`)),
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
