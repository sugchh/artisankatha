import {
  BUSINESS,
  toRupees,
  type AvailabilityState,
  type CatalogProductDTO,
} from "@artisankatha/shared"

import type { LiveStock } from "@/lib/piece"
import { liveStateOf } from "@/lib/product"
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

/** Each state of a variant's stock as an Offer's availability: made to order is a pre-order. */
const AVAILABILITY: Readonly<Record<AvailabilityState, string>> = {
  in_stock: "https://schema.org/InStock",
  made_to_order: "https://schema.org/PreOrder",
  temporarily_reserved: "https://schema.org/InStock",
  sold_out: "https://schema.org/OutOfStock",
}

/**
 * A piece as a Product with an Offer for each variant, its SKU and its availability now: the
 * stock line's, from what the stall can sell (ADR 0076), made to order as a pre-order. A piece of
 * more than one variant has its offers in an AggregateOffer with its lowest and highest price, each
 * at its variant's address, so every SKU and its stock is listed, prices alike or not (ADR 0114).
 */
export function productJsonLd(piece: CatalogProductDTO, live: LiveStock, origin: string) {
  const { product, variants, facts } = piece
  const [lead] = variants
  if (!lead) throw new Error("a shown piece has at least one variant")
  const several = variants.length > 1
  const url = (variantId: string | null) =>
    absoluteUrl(origin, `/products/${product.handle}${variantId ? `?variant=${variantId}` : ""}`)
  const offerOf = (variant: CatalogProductDTO["variants"][number]) => ({
    "@type": "Offer",
    ...(variant.sku ? { sku: variant.sku } : {}),
    url: url(several ? variant.id : null),
    price: String(toRupees(variant.price_paise)),
    priceCurrency: "INR",
    availability: AVAILABILITY[liveStateOf(variant, facts, live).state],
    itemCondition: NEW_CONDITION,
  })
  const offers = variants.map(offerOf)
  const prices = variants.map((variant) => toRupees(variant.price_paise))
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    ...(product.description ? { description: product.description } : {}),
    image: product.images.map((image) => image.url),
    ...(lead.sku ? { sku: lead.sku } : {}),
    brand: { "@type": "Brand", name: BUSINESS.trade_name },
    countryOfOrigin: "IN",
    itemCondition: NEW_CONDITION,
    offers: several
      ? {
          "@type": "AggregateOffer",
          lowPrice: String(Math.min(...prices)),
          highPrice: String(Math.max(...prices)),
          priceCurrency: "INR",
          offerCount: offers.length,
          offers,
        }
      : offerOf(lead),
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
