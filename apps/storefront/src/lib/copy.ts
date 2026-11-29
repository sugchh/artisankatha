// The store's copy rules that more than one page writes. The old store keeps them in the shared
// package, because its emails write them too; they move there when the emails come.

/** A count of pieces: "1 piece", "24 pieces". */
export function pieces(count: number): string {
  return `${count} ${count === 1 ? "piece" : "pieces"}`
}
