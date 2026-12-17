import { lineView, UNREAD, type Bag, type LineView } from "@/lib/bag"
import { readAvailability } from "@/lib/data/availability"
import { readPiece } from "@/lib/data/pieces"
import type { PieceDetail } from "@/lib/piece"
import { reportFailure } from "@/lib/report"

/**
 * The pieces of a bag's lines, once for each handle, by handle, from the cached read a piece's page
 * makes: the bag page's lines, the drawer's cash note and the checkout's cash all read them so. A
 * piece the store no longer shows is null. A read that fails answers what `failed` makes of its
 * error, or throws what `failed` throws.
 */
export async function readPiecesByHandle<Failed>(
  handles: Iterable<string>,
  failed: (error: unknown) => Failed
): Promise<ReadonlyMap<string, PieceDetail | null | Failed>> {
  const unique = [...new Set(handles)]
  const pieces = await Promise.all(unique.map((handle) => readPiece(handle).catch(failed)))
  return new Map(unique.map((handle, index) => [handle, pieces[index] ?? null]))
}

/** The handles of a bag's lines that have one. */
export const handlesOf = (bag: Bag | null) =>
  (bag?.lines ?? []).flatMap((line) => (line.handle ? [line.handle] : []))

/**
 * Each line of a bag as the bag page shows it (ADR 0083): its piece from the cached read by its
 * handle, the read a piece's page and the bag drawer make, and every line's variant as it stands
 * now from one read at this request, as the bag's holder sees it: their own payment's hold never
 * counts against them (ADR 0137). A piece's read that fails is reported, and its line keeps the
 * cart's own words, so the shopper can still change the bag and check out.
 */
export async function readLines(bag: Bag): Promise<LineView[]> {
  const unread = (error: unknown) => {
    reportFailure("bag_piece_read_failed", error)
    return UNREAD
  }
  const [pieces, stock] = await Promise.all([
    readPiecesByHandle(handlesOf(bag), unread),
    readAvailability(
      bag.lines.flatMap((line) => (line.variantId ? [line.variantId] : [])),
      bag.id
    ),
  ])
  return bag.lines.map((line) =>
    lineView(
      line,
      line.handle ? (pieces.get(line.handle) ?? null) : null,
      line.variantId ? (stock.get(line.variantId) ?? null) : null
    )
  )
}
