import { normalizeTerm } from "./crafts"

// The common spellings that the search reads as the store's own: a short list of words shoppers
// type for an item type in a spelling the catalogue doesn't use. It is reviewed in a pull request,
// as the crafts are, and a spelling joins it only with the owner's approval. Beyond it the search
// guesses nothing: no stemming, no fuzzy match. Each entry is one word as `normalizeTerm` folds it,
// leading to a word the list doesn't spell again, and never a craft's name or other spelling. The
// unit test checks all three.

/** Each common spelling, folded, and the store's own word for it. */
export const COMMON_SPELLINGS: ReadonlyMap<string, string> = new Map([
  ["sari", "saree"],
  ["saris", "saree"],
  ["jewelry", "jewellery"],
])

/**
 * The store's own spelling of one word of a search, folded. A word off the list reads as itself.
 */
export function storeSpellingOf(word: string): string {
  const folded = normalizeTerm(word)
  return COMMON_SPELLINGS.get(folded) ?? folded
}
