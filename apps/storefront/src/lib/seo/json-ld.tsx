import { BUSINESS, toRupees } from "@artisankatha/shared"

import type { Available, PieceDetail } from "@/lib/piece"
import { absoluteUrl } from "@/lib/seo/canonical"

// The structured data: the store as an Organization and the site as a WebSite on the home, a piece
// as a Product with its Offer on its own page, and a BreadcrumbList wherever a page has a trail.
// The serialiser escapes "<", so a piece's name can never close the script element, and JsonLd is
// the one place the storefront writes raw HTML (the lint rule in eslint.config.mjs). Prices cross
// into rupees through the one money function. Every address is absolute on the site's origin.

type JsonLdValue = string | number | boolean | null | JsonLdValue[] | { [key: string]: JsonLdValue }

export function serializeJsonLd(value: JsonLdValue): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c")
}

export function JsonLd({ data }: { data: JsonLdValue }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  )
}

/** The store: its trade name, its home, and its 180 px icon as the logo, above the 112 px Google asks for. */
export function organizationJsonLd(origin: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: BUSINESS.trade_name,
    url: absoluteUrl(origin, "/"),
    logo: absoluteUrl(origin, "/apple-icon.png"),
  } satisfies JsonLdValue
}

/** The site's name for search results. No SearchAction: the search page stays out of the index. */
export function websiteJsonLd(origin: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: BUSINESS.trade_name,
    url: absoluteUrl(origin, "/"),
  } satisfies JsonLdValue
}

const NEW_CONDITION = "https://schema.org/NewCondition"

/**
 * A piece as a Product with its one Offer. Its availability is the stock line's: out of stock at
 * none left, in stock while some are left or nothing caps the count (ADR 0076). The stall's own
 * catalogue says which pieces are made to order, and has variants with SKUs, from slice 32.
 */
export function productJsonLd(piece: PieceDetail, available: Available, origin: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: piece.title,
    ...(piece.description ? { description: piece.description } : {}),
    image: [...piece.photos],
    brand: { "@type": "Brand", name: BUSINESS.trade_name },
    countryOfOrigin: "IN",
    itemCondition: NEW_CONDITION,
    offers: {
      "@type": "Offer",
      url: absoluteUrl(origin, `/products/${piece.handle}`),
      price: String(toRupees(piece.price)),
      priceCurrency: "INR",
      availability:
        available === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
      itemCondition: NEW_CONDITION,
    },
  } satisfies JsonLdValue
}

/** A step of a trail: the name the shopper reads, and the page's path. */
type Crumb = Readonly<{ name: string; path: string }>

/** A trail as a BreadcrumbList, each step numbered from one and absolute on the site's origin. */
export function breadcrumbJsonLd(trail: readonly Crumb[], origin: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(origin, crumb.path),
    })),
  } satisfies JsonLdValue
}
