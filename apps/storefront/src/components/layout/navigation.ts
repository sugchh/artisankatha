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

/**
 * The navigation, in order: the header's row from 768 px. The old store's also holds Crafts of
 * India, the Blog and Gifts under ₹1,000. Each joins here with its page, so no link leads to a
 * page this store doesn't build yet (ADR 0041).
 */
export const PRIMARY_NAV: readonly NavItem[] = [NEW_IN, ...KINDS]

/**
 * The menu's rows: the navigation's own, today. Crafts of India will join the navigation and stay
 * out of these rows, because it heads the menu's list of crafts.
 */
export const MENU_NAV: readonly NavItem[] = PRIMARY_NAV

/** A step of a page's trail: the page's name, and its path. */
export type Crumb = Readonly<{ name: string; path: string }>

/** The trails' fixed steps. A listing's own step comes from its page. */
export const CRUMBS = {
  home: { name: "Home", path: "/" },
  shop: { name: "All pieces", path: "/shop" },
} as const satisfies Record<string, Crumb>
