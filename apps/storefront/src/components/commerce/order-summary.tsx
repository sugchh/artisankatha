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
 * tabular figures, and the total, when there is one, last in the Price role. What follows the sums
 * comes as children.
 */
export function OrderSummary({
  rows,
  total,
  children,
}: {
  rows: readonly SummaryRow[]
  total: SummaryRow | null
  children?: ReactNode
}) {
  return (
    <section
      aria-labelledby="order-summary-heading"
      className="rounded-md border border-transparent bg-khadi p-6"
    >
      <h2 id="order-summary-heading" className="text-h3">
        Order summary
      </h2>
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
      </dl>
      {children}
    </section>
  )
}
