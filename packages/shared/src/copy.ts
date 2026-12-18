// The copy rules both apps write: the storefront's pages and the backend's emails.

/** The word a count of pieces takes: "piece" for one, "pieces" for any other number. */
export function pieceNoun(count: number): string {
  return count === 1 ? "piece" : "pieces"
}

/** A count of pieces: "1 piece", "24 pieces". */
export function pieces(count: number): string {
  return `${count} ${pieceNoun(count)}`
}
