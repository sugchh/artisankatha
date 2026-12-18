import type { FactRow } from "@/lib/product"
import { cn } from "@/lib/utils"

// The facts list, as in the old store: a dl of one-line facts, each a row with a 120 px term
// column and a 12 px gap, 8 px between rows, the terms in Small dust and the values in Small kajal
// at 500, with no rules between rows. The term's column is a basis, not a width, so at enlarged
// text on a phone each value goes under its term, and a long word breaks inside its room. A wide
// row, what's included or the care, is prose: its words go under its term, 4 px down, in Small 400
// at the measure (ADR 0114). It draws nothing when no row is filled.
export function FactsList({ rows, className }: { rows: readonly FactRow[]; className?: string }) {
  if (rows.length === 0) return null
  return (
    <dl className={cn("grid gap-y-2 text-small", className)}>
      {/* A set has a length for each of its pieces, so rows are told apart by their place. */}
      {rows.map((row, index) => (
        <div key={index} className={cn("flex flex-wrap gap-x-3", row.wide && "gap-y-1")}>
          <dt className="basis-30 wrap-anywhere text-dust">{row.term}</dt>
          <dd
            className={cn(
              "min-w-0 wrap-anywhere text-kajal",
              row.wide ? "basis-full font-normal" : "grow basis-30 font-medium"
            )}
          >
            {row.href ? <a href={row.href}>{row.detail}</a> : row.detail}
          </dd>
        </div>
      ))}
    </dl>
  )
}
