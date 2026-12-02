// The store's copy rules that more than one page writes. The old store keeps them in the shared
// package, because its emails write them too; they move there when the emails come.

/** A count of pieces: "1 piece", "24 pieces". */
export function pieces(count: number): string {
  return `${count} ${count === 1 ? "piece" : "pieces"}`
}

/** A listing's description for a search engine: "Every piece in the stall, the newest first, …". */
export function listingDescription(opening: string): string {
  return `${opening}, the newest first, each with its photograph and price.`
}
