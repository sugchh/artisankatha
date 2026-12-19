import { PRICE_BANDS } from "@artisankatha/shared"
import type { UrlObject } from "node:url"

import type { PolicyKind } from "@/lib/content"

// The shell's links, written once: the header, the phone menu, the footer, the policy menu and the
// pages' trails read them. The order is code, reviewed in a pull request.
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

/** Help, in the same place in the header on every page (WCAG 3.2.6). */
export const HELP: NavItem = { label: "Help", href: { pathname: "/help" } }

export const HELP_AND_CONTACT: NavItem = { label: "Help and contact", href: HELP.href }

/** Your orders: the account's first page, where every order of the account stays. */
export const YOUR_ORDERS: NavItem = { label: "Your orders", href: { pathname: "/account" } }

/** No page looks an order up: Help's first question says where the order's link is. */
export const WHERES_MY_ORDER: NavItem = {
  label: "Where's my order?",
  href: { pathname: "/help", hash: "wheres-my-order" },
}

export const ABOUT_US: NavItem = { label: "About us", href: { pathname: "/about" } }

const policy = (label: string, kind: PolicyKind): NavItem => ({
  label,
  href: { pathname: `/policies/${kind}` },
})

/** Each policy's link. Privacy joins with its page (slice 78). */
export const POLICY_LINKS: Readonly<Record<PolicyKind, NavItem>> = {
  "delivery-and-returns": policy("Delivery and returns", "delivery-and-returns"),
  "cash-on-delivery": policy("Cash on delivery", "cash-on-delivery"),
  terms: policy("Terms of sale", "terms"),
  grievance: policy("Grievance redressal", "grievance"),
}

/** The policy menu's rows, in its order. */
export const POLICY_MENU: readonly NavItem[] = Object.values(POLICY_LINKS)

/** The help links of the phone menu and of the footer's first column. */
export const HELP_LINKS: readonly NavItem[] = [
  POLICY_LINKS["delivery-and-returns"],
  POLICY_LINKS["cash-on-delivery"],
  WHERES_MY_ORDER,
  HELP_AND_CONTACT,
]

/**
 * The footer's two columns. The kinds of piece are the header's navigation, so the footer leaves
 * them out. The Blog joins The stall with its page (slice 70).
 */
export const FOOTER_GROUPS: readonly Readonly<{ heading: string; links: readonly NavItem[] }>[] = [
  { heading: "Help", links: HELP_LINKS },
  { heading: "The stall", links: [CRAFTS_OF_INDIA, ABOUT_US] },
]

/** The links of the footer's last line, beside the seller's name and GSTIN. */
export const LEGAL_LINKS: readonly NavItem[] = [POLICY_LINKS.terms, POLICY_LINKS.grievance]

/** A step of a page's trail: the page's name, and its path. */
export type Crumb = Readonly<{ name: string; path: string }>

/** The trails' fixed steps. A listing's own step comes from its page. */
export const CRUMBS = {
  home: { name: "Home", path: "/" },
  shop: { name: "All pieces", path: "/shop" },
  crafts: { name: CRAFTS_OF_INDIA.label, path: "/crafts" },
  help: { name: HELP.label, path: "/help" },
  about: { name: ABOUT_US.label, path: "/about" },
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
