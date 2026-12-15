// The one rule for a value in an address: lower-case words joined by hyphens. One pattern for every
// value the store accepts, such as a piece's handle, and one way to make a value from words a
// shopper reads, such as an item type's name.

/** Lower-case letters and digits in words joined by single hyphens: "chhau-mask-making". */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * The longest handle a piece may have. Each handle an address asks for can become a cache entry,
 * so a cap keeps a flood of long made-up handles from pushing real entries out (ADR 0110).
 */
export const HANDLE_MAX = 100

/**
 * Whether a text can be a piece's handle, the one rule both apps hold a handle to: the slug's
 * pattern, 100 characters at most. Medusa takes a handle in any script and of any length; the
 * store keeps the old store's rule.
 */
export function isProductHandle(text: string): boolean {
  return text.length <= HANDLE_MAX && SLUG_PATTERN.test(text)
}

/** A URL value from a display value: "Cushion cover" becomes "cushion-cover". */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
}

/**
 * A text with its accents taken off: "papier-mâché" becomes "papier-mache". The publish gate offers
 * the result as a handle when that alone makes one, and a search folds every word with it. Only the
 * accents of the Latin, Greek and Cyrillic letters go: an Indic script writes its vowels as marks
 * too, and a Bengali word without them is another word.
 */
export function foldAccents(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
}
