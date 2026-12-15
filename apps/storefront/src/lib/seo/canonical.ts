import { listingSearch, parseListingParams, type SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"
import { getImageProps } from "next/image"

import { SEARCH_THE_STALL, piecesMatching, sortPhrase } from "@/lib/copy"
import { env } from "@/lib/env"
import type { PieceDetail } from "@/lib/piece"

// The canonical and robots rule: one decision over a page's path and its query. A listing with no
// parameter, or only a page, is the page search engines should hold, its page included. A listing
// with any other parameter (a filter, an order, a search, a tracking tag) points at its bare path
// and asks not to be indexed, so the stall is never indexed a dozen times over. A piece's page
// points at itself, without the variant. Paths stay relative: the root layout's metadataBase makes
// them absolute. Beside the rule, a page's social card.

export type UrlRule = Readonly<{ canonical: string; index: boolean }>

/** A path made absolute on the site's origin, written with or without a slash at its end. */
export function absoluteUrl(origin: string, path: string): string {
  return new URL(path, origin).href
}

export function urlRule(pathname: string, params: SearchParams): UrlRule {
  if (pathname.startsWith("/products/")) return { canonical: pathname, index: true }
  const keys = Object.keys(params).filter((key) => params[key] !== undefined)
  if (keys.every((key) => key === "page")) {
    const { page } = parseListingParams(params)
    return { canonical: `${pathname}${listingSearch({ page })}`, index: true }
  }
  return { canonical: pathname, index: false }
}

/** A card's photograph: its address and the words that say what it shows. */
type CardPhoto = Readonly<{ url: string; alt: string }>

// The social card. A page with a photograph of its own carries it: a piece's page its first.
// Every other page sets no openGraph and takes the brand card, app/opengraph-image.jpg, which
// Next.js gives every route that sets none of its own. A page's own openGraph replaces the card
// whole, so openGraph is set here alone, and only with a photograph (the lint rule beside it).
// The photograph goes through the store's own image path, as next/image serves it, so a card never
// names the backend's address. At 600 px, Next.js takes its 1,200 px size for twice the density:
// the width a large card asks for. The address is made absolute here, as the old store's test asks:
// Next.js joins a relative one onto metadataBase as a file path, which would fold the scheme inside
// the deployed store's image address (lib/image-loader.ts) from "https://" to "https:/".
const CARD_WIDTH = 600

/** A photograph's address as a social card shows it: the store's own image path, absolute. */
function cardImageUrl(src: string): string {
  const { props } = getImageProps({ src, alt: "", width: CARD_WIDTH, height: CARD_WIDTH })
  return absoluteUrl(env().public.siteUrl, props.src)
}

/** A page's social card from its photograph, with its alt text; none without one. */
export function openGraphImage(photo: CardPhoto | null): Pick<Metadata, "openGraph"> {
  if (!photo) return {}
  return { openGraph: { images: [{ url: cardImageUrl(photo.url), alt: photo.alt }] } }
}

/**
 * A craft's photograph for its social card: its own once its content file has one, else its newest
 * piece's, which the stall's craft facet carries. Never another craft's, so a craft with neither
 * takes the brand card.
 */
export function craftPhoto(
  hero: CardPhoto | null,
  handle: string,
  stall: Readonly<{
    facets: Readonly<{ craft: readonly Readonly<{ key: string; images: readonly CardPhoto[] }>[] }>
  }> | null
): CardPhoto | null {
  return hero ?? stall?.facets.craft.find(({ key }) => key === handle)?.images[0] ?? null
}

/**
 * A listing's metadata: its title, its description, the rule above and, for a craft's page, its
 * photograph. The title is the listing's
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
  image = null,
}: {
  name: string
  description: string
  path: string
  params: SearchParams
  /** The listing's own photograph for its social card: only a craft has one. */
  image?: CardPhoto | null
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
    ...openGraphImage(image),
  }
}

/**
 * The search page's metadata: its term in the title, read from the address alone. It is never in a
 * search engine's index, since a search is the store's own pieces over again, and its links are
 * followed. It names no canonical: a page kept out of the index stands for no other.
 */
export function searchMetadata(term: string | null): Metadata {
  return {
    title: term === null ? SEARCH_THE_STALL : piecesMatching(term),
    robots: { index: false, follow: true },
  }
}

/** A piece's meta description: its description's first sentence, else its name. */
export function metaDescription(piece: Pick<PieceDetail, "title" | "description">): string {
  const first = piece.description?.split(/(?<=\.)\s+/)[0]?.trim()
  return first || piece.title
}

/**
 * A piece's metadata: its name, its description's first sentence, its own path as the canonical,
 * and its first photograph for the social card, described by its own alt text as the gallery
 * describes it (ADR 0114).
 */
export function productMetadata(piece: PieceDetail): Metadata {
  const rule = urlRule(`/products/${piece.handle}`, {})
  return {
    title: piece.title,
    description: metaDescription(piece),
    alternates: { canonical: rule.canonical },
    robots: { index: rule.index, follow: true },
    ...openGraphImage(piece.photo),
  }
}
