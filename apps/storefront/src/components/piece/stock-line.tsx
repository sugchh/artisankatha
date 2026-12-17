import { ClockIcon, HouseIcon } from "lucide-react"

import type { StockLine, StockMark } from "@/lib/piece"

// The stock line, 12 px under a piece's price (DESIGN.md, "Buy row"): an 8 px mark, 8 px before
// the words, which are set in Body 700 in kajal, and what follows them in small dust. A neem dot
// says the piece is in stock, the rani dot that few are left, a kajal ring that none is (ADR 0077),
// a 16 px clock in the words' kajal that other shoppers are paying for the last of it (ADR 0137),
// and a 16 px house that a one-of-a-kind piece has found a home (ADR 0114). The words carry the
// state, so the mark is hidden from screen readers. A long word of the store's own (ADR 0122)
// breaks inside the line. The id is the one the old store's browser tests read.

/** The stock line's id, which a turned-off buy button names as its reason. */
export const STOCK_LINE_ID = "stock-line"

/** The 8 px dots and ring before the words. */
const DOTS: Readonly<Record<Exclude<StockMark, "clock" | "home">, string>> = {
  dot: "size-2 shrink-0 rounded-pill bg-neem",
  "last-few": "size-2 shrink-0 rounded-pill bg-rani",
  ring: "size-2 shrink-0 rounded-pill border border-kajal",
}

/** The mark before the words. A bag line's small form of the stock line sets it too. */
export function StockMarkIcon({ mark }: { mark: StockMark }) {
  if (mark === "clock") {
    return <ClockIcon size={16} aria-hidden="true" focusable="false" className="size-4 shrink-0" />
  }
  if (mark === "home") {
    return <HouseIcon size={16} aria-hidden="true" focusable="false" className="size-4 shrink-0" />
  }
  return <span aria-hidden="true" className={DOTS[mark]} />
}

/** A piece's stock line under its price, or leading a sold piece's page, over it. */
export function StockLineView({
  line,
  className = "mt-3",
}: {
  line: StockLine
  className?: string
}) {
  return (
    <p
      id={STOCK_LINE_ID}
      className={`${className} flex flex-wrap items-center gap-x-2 text-body wrap-anywhere text-kajal`}
    >
      <StockMarkIcon mark={line.mark} />
      <span className="font-bold">{line.lead}</span>
      {line.rest ? <span className="text-small text-dust">{line.rest}</span> : null}
    </p>
  )
}
