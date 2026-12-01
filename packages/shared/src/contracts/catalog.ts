// The catalogue's numbers that every listing shares. The old store keeps them beside its
// catalogue contract, the zod schema of GET /store/catalog. That route and its schema come with
// slice 28 in round 3; until then the storefront applies a listing's state to the stall itself
// (ADR 0053), with these same numbers.

/** How many cards a listing shows on one page. */
export const CATALOG_PAGE_SIZE = 24

/** The orders a listing can take, the default first. Any other value in an address reads as it. */
export const CATALOG_SORTS = ["newest", "price_asc", "price_desc"] as const
export type CatalogSort = (typeof CATALOG_SORTS)[number]

/** The longest search a listing reads. A longer one searches its opening words. */
export const CATALOG_QUERY_MAX = 120
