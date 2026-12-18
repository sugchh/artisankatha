import type { ReactNode } from "react"

import type { SummaryRow } from "@/lib/delivery"

// A row's name at the left and its amount at the right, on one baseline. A long amount goes under
// the name, still at the right, as with the text enlarged. On the bag page (its group/bag) the
// amounts turn dust over 120 ms while a line's press runs, since its answer changes them.
const ROW = "flex flex-wrap items-baseline gap-x-4 py-3"
const AMOUNT =
  "ml-auto font-bold tabular-nums transition-colors group-has-[form[aria-busy=true]]/bag:text-dust"

/**
 * The order summary (DESIGN.md, Order summary): a khadi panel with a transparent edge that forced
 * colours paint, 1 px jute rules between its rows, every amount at the right in Bricolage 700 with
 * tabular figures, and the total, when there is one, in the Price role. An order's refunds follow
 * the total, a row each, so a refund never lowers it (ADR 0101). A page may name the panel its own
 * way, as the payment-confirming page's "Your bag" (ADR 0138), and list the pieces above the sums.
 * What follows the sums comes as children.
 */
export function OrderSummary({
  rows,
  total,
  refunds = [],
  title = "Order summary",
  lines,
  children,
}: {
  rows: readonly SummaryRow[]
  total: SummaryRow | null
  refunds?: readonly SummaryRow[]
  title?: string
  /** The pieces, above the sums. */
  lines?: ReactNode
  children?: ReactNode
}) {
  return (
    <section
      aria-labelledby="order-summary-heading"
      className="rounded-md border border-transparent bg-khadi p-6"
    >
      <h2 id="order-summary-heading" className="text-h3">
        {title}
      </h2>
      {lines}
      <dl className="mt-4 divide-y-1 divide-jute">
        {rows.map((row) => (
          <div key={row.label} className={ROW}>
            <dt>{row.label}</dt>
            <dd className={AMOUNT}>{row.amount}</dd>
          </div>
        ))}
        {total ? (
          <div className={`${ROW} font-bold`}>
            <dt>{total.label}</dt>
            <dd className={`${AMOUNT} text-price`}>{total.amount}</dd>
          </div>
        ) : null}
        {/* Two refunds may start on one day, so their rows are told apart by their place. */}
        {refunds.map((row, index) => (
          <div key={index} className={ROW}>
            <dt>{row.label}</dt>
            <dd className={AMOUNT}>{row.amount}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  )
}
