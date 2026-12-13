import type { ReactNode } from "react"

// The phone's buy bar (ADR 0080, ADR 0081), as in the old store: below 768 px it is pinned to the
// foot of the screen, and from 768 px there is none. A piece's sits in the buy row, where its
// button submits the row's own form, and the bag's on the bag page; both are drawn over the whole
// page. Its track is positioned against the body, which theme.css positions below 768 px, so
// nothing between the body and the bar may be positioned below 768 px. The track's first box is as
// tall as the body, so the bar's own place is after the body's end: there it takes its own room at
// any text size, and never covers the end of the page. Presses go through the track to the page
// under it. While a sheet or a dialog is open, the bar is hidden.

/** Below 768 px: as tall as the body, and drawn over the page. */
const TRACK = "pointer-events-none absolute inset-0 z-40 before:block before:h-full md:hidden"
/**
 * The bar: cotton under a jute rule, 12 px round its button and the safe area's inset under it. It
 * fades out in 200 ms as a sheet or a dialog opens, and back in as it closes.
 */
const FRAME =
  "pointer-events-auto sticky bottom-0 border-t-1 border-jute bg-cotton px-5 pt-2.75 pb-[calc(0.75rem+env(safe-area-inset-bottom))] transition-[opacity,visibility] duration-200 ease-out overlay-open:invisible overlay-open:opacity-0 overlay-open:ease-in"

/**
 * The phone's buy bar: a piece's holds one large button or link, with a line over it while there
 * is a choice or a term to name ("piece-line", ADR 0114), and the bag's its total over Checkout.
 * theme.css reads the kind for the room the bar keeps at the page's foot.
 */
export function BuyBar({
  kind = "piece",
  children,
}: {
  kind?: "piece" | "piece-line" | "total"
  children: ReactNode
}) {
  return (
    <div className={TRACK}>
      <div data-buy-bar={kind} className={FRAME}>
        {/* The button keeps the buy row's measure, as on a phone turned on its side. */}
        <div className="max-w-measure">{children}</div>
      </div>
    </div>
  )
}
