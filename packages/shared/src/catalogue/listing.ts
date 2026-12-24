// A listing's numbers, which the address's reader (facets.ts) and the catalogue contract
// (contracts/catalog.ts) share. This file imports no zod on purpose: facets.ts runs in the
// listing's islands in the browser, and a number read from the contract would carry zod into
// them, with its eval probe that the store's security policy refuses (ADR 0110).

/** How many cards a listing shows on one page. */
export const CATALOG_PAGE_SIZE = 24

/** The orders a listing can take, the default first. Any other value in an address reads as it. */
export const CATALOG_SORTS = ["newest", "price_asc", "price_desc"] as const
export type CatalogSort = (typeof CATALOG_SORTS)[number]

/** The longest search a listing reads. A longer one searches its opening words. */
export const CATALOG_QUERY_MAX = 120

/** The most values a listing applies in one facet. The facets hold about a dozen values. */
export const CATALOG_FACET_VALUES_MAX = 20

/**
 * The most photographs one craft or item type brings with it: the home shows each photograph once,
 * and its plate and Just in show ten at most before Shop by type chooses. A type's tile that finds
 * all ten shown repeats its newest (ADR 0177).
 */
export const CATALOG_FACET_PHOTOS = 10

/** The longest category handle or facet value a listing reads, a handle's own cap. */
export const CATALOG_VALUE_MAX = 100
