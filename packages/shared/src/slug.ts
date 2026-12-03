// The one rule for a value in an address: lower-case words joined by hyphens. One pattern for every
// value the store accepts, such as a piece's handle, and one way to make a value from words a
// shopper reads, such as an item type's name.

/** Lower-case letters and digits in words joined by single hyphens: "chhau-mask-making". */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** A URL value from a display value: "Cushion cover" becomes "cushion-cover". */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
}
