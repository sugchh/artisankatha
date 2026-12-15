import { PRICE_BANDS } from "@artisankatha/shared"
import type { UrlObject } from "node:url"

// The shell's links, written once: the header's row, the phone menu and the pages' trails read
// them, and the footer will when its links come. The order is code, reviewed in a pull request.
// Each link is a URL object, as the header's are.
export type NavItem = Readonly<{
  label: string
  href: UrlObject
  /** A path prefix, ending in "/", whose pages are the item's too: "/crafts/" for the crafts. */
  section?: string
}>

/** New in: the shop, newest first. */
export const NEW_IN: NavItem = { label: "New in", href: { pathname: "/shop" } }

const kind = (label: string, handle: string): NavItem => ({
  label,
  href: { pathname: `/shop/${handle}` },
})

/**
 * The four kinds of piece, in the navigation's order. Each is a category in Medusa, named here by
 * its handle: the seed makes the four, and the browser tests open each row (ADR 0055).
 */
export const KINDS: readonly NavItem[] = [
  kind("Textiles", "textiles"),
  kind("Home and living", "home-and-living"),
  kind("Art", "art"),
  kind("Jewellery", "jewellery"),
]

const [LOWEST_BAND] = PRICE_BANDS

/**
 * Gifts under ₹1,000: the shop filtered to the lowest price band, named from the band. The address
 * sets the band, so `currentNavItem` tells it from New in (ADR 0063).
 */
const GIFTS: NavItem = {
  label: `Gifts ${LOWEST_BAND.label.toLowerCase()}`,
  href: { pathname: "/shop", query: { price: LOWEST_BAND.key } },
}

/** Crafts of India: the crafts' page, whose section holds each craft's own page. */
export const CRAFTS_OF_INDIA: NavItem = {
  label: "Crafts of India",
  href: { pathname: "/crafts" },
  section: "/crafts/",
}

/**
 * The navigation, in order: the header's row from 768 px. The old store's also holds the Blog,
 * after Crafts of India. It joins with its page, so no link leads to a page this store doesn't
 * build yet (ADR 0041).
 */
export const PRIMARY_NAV: readonly NavItem[] = [NEW_IN, ...KINDS, CRAFTS_OF_INDIA, GIFTS]

/** The menu's rows: the navigation's without Crafts of India, which heads the menu's crafts. */
export const MENU_NAV: readonly NavItem[] = PRIMARY_NAV.filter((item) => item !== CRAFTS_OF_INDIA)

/** A step of a page's trail: the page's name, and its path. */
export type Crumb = Readonly<{ name: string; path: string }>

/** The trails' fixed steps. A listing's own step comes from its page. */
export const CRUMBS = {
  home: { name: "Home", path: "/" },
  shop: { name: "All pieces", path: "/shop" },
  crafts: { name: CRAFTS_OF_INDIA.label, path: "/crafts" },
} as const satisfies Record<string, Crumb>

/** A kind of piece as a step of a trail: its name, and its page's path. */
export const categoryCrumb = (category: Readonly<{ name: string; handle: string }>): Crumb => ({
  name: category.name,
  path: `${CRUMBS.shop.path}/${category.handle}`,
})

/** A craft as a step of a trail: its name, and its page's path. */
export const craftCrumb = (craft: Readonly<{ name: string; handle: string }>): Crumb => ({
  name: craft.name,
  path: `${CRUMBS.crafts.path}/${craft.handle}`,
})
