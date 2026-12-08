// The store's copy rules that more than one page writes. The old store keeps them in the shared
// package, because its emails write them too; they move there when the emails come.

import type { CatalogSort } from "@artisankatha/shared"

const COUNT_WORDS = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
]

/** A count as running text writes it: in words up to ten ("two"), in figures past it ("11"). */
export function countInWords(count: number): string {
  return COUNT_WORDS[count] || String(count)
}

/** The word a count of pieces takes: "piece" for one, "pieces" for any other number. */
export function pieceNoun(count: number): string {
  return count === 1 ? "piece" : "pieces"
}

/** A count of pieces: "1 piece", "24 pieces". */
export function pieces(count: number): string {
  return `${count} ${pieceNoun(count)}`
}

/** A listing's description for a search engine: "Every piece in the stall, the newest first, …". */
export function listingDescription(opening: string): string {
  return `${opening}, the newest first, each with its photograph and price.`
}

/** What a shopper reads for each sort order: in Sort's list and on its pill. */
export const SORT_LABELS: Readonly<Record<CatalogSort, string>> = {
  newest: "Newest",
  price_asc: "Price, low to high",
  price_desc: "Price, high to low",
}

/**
 * A sort order in words, after a count or a listing's name: "newest first", "sorted by price, low
 * to high". A screen reader hears it in the count's status, and the tab's title carries it.
 */
export function sortPhrase(sort: CatalogSort): string {
  return sort === "newest" ? "newest first" : `sorted by ${SORT_LABELS[sort].toLowerCase()}`
}
