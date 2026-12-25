// The storefront's cache tags (ADR 0050). Each cached read on the storefront carries one, and the
// backend names the tags a change touched when it asks the storefront to drop them, so the names
// live once. `catalog` is every read of the pieces. `settings` is the store's own setup, such as
// its one region. `about` is the saved version of About, which a save alone changes (ADR 0175).
export const CACHE_TAGS = {
  catalog: "catalog",
  settings: "settings",
  about: "about",
} as const

/** One of the storefront's cache tags. */
export type CacheTag = (typeof CACHE_TAGS)[keyof typeof CACHE_TAGS]
