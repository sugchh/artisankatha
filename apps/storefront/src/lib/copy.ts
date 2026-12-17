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

/** The word a count of minutes takes: "minute" for one, "minutes" for any other number. */
export function minutesNoun(count: number): string {
  return count === 1 ? "minute" : "minutes"
}

/** A text with its first letter a capital: "kantha" becomes "Kantha". */
export function capitalise(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

/** A text with its first letter small, to run on inside a sentence: "Sold out" becomes "sold out". */
export function lowerFirst(text: string): string {
  return `${text.charAt(0).toLowerCase()}${text.slice(1)}`
}

/** A clause with one full stop after it: "Dry clean" and "Dry clean." both read "Dry clean.". */
export function fullStop(text: string): string {
  return text.endsWith(".") ? text : `${text}.`
}

const CONJUNCTION = new Intl.ListFormat("en-IN", { type: "conjunction" })

/** "cotton", "cotton and jute", "cotton, jute and wool". */
export function listInWords(items: readonly string[]): string {
  return CONJUNCTION.format(items)
}

/**
 * The caption a photograph's credit earns: the credit, only when its licence asks for it to show.
 * The record's own flag says so, a piece's photograph note or a craft's content file, never the
 * licence's wording.
 */
export function creditCaption(
  photo: Readonly<{ credit: string | null; requires_attribution: boolean }>
): string | null {
  return photo.requires_attribution && photo.credit ? photo.credit : null
}

/** A count of pieces: "1 piece", "24 pieces". */
export function pieces(count: number): string {
  return `${count} ${pieceNoun(count)}`
}

/**
 * The search page's name: its h1 and its title before a search, and the label of every search
 * field.
 */
export const SEARCH_THE_STALL = "Search the stall"

/** A search field's hint: "Search 73 pieces", with no number while none is known or for sale. */
export function searchHint(count: number | null): string {
  return `Search ${count ? pieces(count) : "pieces"}`
}

/**
 * A search's title: "Pieces matching kantha". Its h1 counts the pieces too, which a title doesn't
 * read.
 */
export function piecesMatching(term: string): string {
  return `Pieces matching ${term}`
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

/** Your details' line after a Connect Google run that didn't finish (ADR 0136). */
export const GOOGLE_CONNECT_FAILED = "We couldn't connect Google. Please try again."

/** What Your details asks of an account that hasn't used Google: the Google account to choose. */
export function connectGoogleFor(email: string): string {
  return `Connect the Google account for ${email}.`
}

/**
 * Your details' line after a Connect Google run whose Google account had another email. It asks
 * again for the account's own, and never shows Google's address.
 */
export function googleOtherEmail(email: string): string {
  return `That Google account has another email. ${connectGoogleFor(email)}`
}

/** What Register, Forgot and Change password say when the security check can't load (ADR 0135). */
export const SECURITY_CHECK_UNAVAILABLE =
  "The security check couldn't load. Reload the page to try again."

/** What cash on delivery says when its security check can't load: paying online needs none. */
export const COD_CHECK_UNAVAILABLE =
  "The security check couldn't load. Reload the page to try again, or pay online."
