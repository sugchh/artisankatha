import { lineView, UNREAD, type Bag, type LineView } from "@/lib/bag"
import { readPiece, readStock } from "@/lib/data/pieces"
import { reportFailure } from "@/lib/report"

/**
 * Each line of a bag as the bag page shows it (ADR 0083): its piece from the cached read by its
 * handle, the read a piece's page and the bag drawer make, and what the stall can sell now of
 * every line's variant from one read at this request. A piece's read that fails is reported, and
 * its line keeps the cart's own words, so the shopper can still change the bag and check out.
 */
export async function readLines(bag: Bag): Promise<LineView[]> {
  const pieceOf = (handle: string) =>
    readPiece(handle).catch((error: unknown) => {
      reportFailure("bag_piece_read_failed", error)
      return UNREAD
    })
  const [pieces, stock] = await Promise.all([
    Promise.all(bag.lines.map((line) => (line.handle ? pieceOf(line.handle) : null))),
    readStock(bag.lines.flatMap((line) => (line.variantId ? [line.variantId] : []))),
  ])
  return bag.lines.map((line, index) =>
    lineView(
      line,
      pieces[index] ?? null,
      line.variantId ? (stock.get(line.variantId) ?? null) : null
    )
  )
}
