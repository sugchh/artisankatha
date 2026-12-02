import type { UrlObject } from "node:url"

// The shell's links, written once: the phone menu and the pages' trails read them now, and the
// header's row and the footer will when they come. The order is code, reviewed in a pull request.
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
 * The menu's rows, in order. The old store's menu also lists the Blog and Gifts under ₹1,000.
 * Each joins here with its page, so no row leads to a page this store doesn't build yet
 * (ADR 0041).
 */
export const MENU_NAV: readonly NavItem[] = [NEW_IN, ...KINDS]

/** A step of a page's trail: the page's name, and its path. */
export type Crumb = Readonly<{ name: string; path: string }>

/** The trails' fixed steps. A listing's own step comes from its page. */
export const CRUMBS = {
  home: { name: "Home", path: "/" },
  shop: { name: "All pieces", path: "/shop" },
} as const satisfies Record<string, Crumb>
