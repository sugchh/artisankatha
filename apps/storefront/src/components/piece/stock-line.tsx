import type { StockLine, StockMark } from "@/lib/piece"

// The stock line, 12 px under a piece's price (DESIGN.md, "Buy row"): an 8 px mark, 8 px before
// the words, which are set in Body 700 in kajal. A neem dot says the piece is in stock, the rani
// dot that few are left, a kajal ring that none is (ADR 0077). The words carry the state, so the
// mark is hidden from screen readers. The id is the one the old store's browser tests read.

/** The 8 px mark before the words: a filled dot, or a ring in the theme's 1.5 px edge. */
const MARKS: Readonly<Record<StockMark, string>> = {
  dot: "size-2 shrink-0 rounded-pill bg-neem",
  "last-few": "size-2 shrink-0 rounded-pill bg-rani",
  ring: "size-2 shrink-0 rounded-pill border border-kajal",
}

/** The mark before the words. A bag line's small form of the stock line sets it too. */
export function StockMarkIcon({ mark }: { mark: StockMark }) {
  return <span aria-hidden="true" className={MARKS[mark]} />
}

/** A piece's stock line under its price. */
export function StockLineView({ line }: { line: StockLine }) {
  return (
    <p id="stock-line" className="mt-3 flex items-center gap-x-2 text-body text-kajal">
      <StockMarkIcon mark={line.mark} />
      <span className="font-bold">{line.lead}</span>
    </p>
  )
}
