// The copy rules both apps write: the storefront's pages, and the backend's emails and invoices.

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

/** A text with its first letter a capital: "kantha" becomes "Kantha". */
export function capitalise(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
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
