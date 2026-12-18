import { pieceNoun } from "@artisankatha/shared"
import type { ReactNode } from "react"

import { flushLink } from "@/components/ui/button-variants"
import type { PanelFacet, PanelValue } from "@/lib/listing"

// A group of the filters (DESIGN.md, Filters), for the panel the server writes (facet-panel.tsx)
// and the sheet the Filters pill fetches (filter-sheet.tsx), so the two read as one. A fieldset
// under the facet's name in capitals, then a row for each value. Past six values the rest wait in
// a native disclosure, "Show 8 more", which reads "Show fewer" once open, and starts open when one
// of the rest is applied. The caller hands over each value's box: a field of the listing's form in
// the panel, the shopper's own choice in the sheet. A plain module with no hooks, so the server
// draws it, and the sheet takes it as it is.

/**
 * One value's row: the whole row is the checkbox's label. The value's name at 700 while ticked and
 * in dust while it has no pieces, then its count in a 32 px slot at the right. The space between
 * the two spans makes the box's name "Diary 9 pieces", not "Diary9 pieces".
 */
function ValueRow({
  value,
  rowClassName,
  box,
}: {
  value: PanelValue
  rowClassName: string
  box: (value: PanelValue) => ReactNode
}) {
  return (
    <li>
      <label
        className={`group/row flex cursor-pointer items-center gap-3 has-disabled:cursor-default ${rowClassName}`}
      >
        {box(value)}
        <span className="flex-1 text-body text-kajal group-has-checked/row:font-bold group-has-disabled/row:text-dust">
          {value.label}
        </span>{" "}
        <span className="w-8 shrink-0 text-right text-small text-dust tabular-nums">
          {value.count}
          <span className="sr-only"> {pieceNoun(value.count)}</span>
        </span>
      </label>
    </li>
  )
}

/** A facet's group: its name, its first six rows, and "Show 8 more" for the rest. */
export function FacetGroup({
  group,
  rowClassName,
  box,
}: {
  group: PanelFacet
  /** The row's height: 44 px in the panel, 48 px in the sheet. */
  rowClassName: string
  /** The value's checkbox. */
  box: (value: PanelValue) => ReactNode
}) {
  const rows = (values: readonly PanelValue[]) =>
    values.map((value) => (
      <ValueRow key={value.key} value={value} rowClassName={rowClassName} box={box} />
    ))
  return (
    <fieldset data-facet={group.key} className="min-w-0">
      <legend className="flex min-h-7 items-center text-label text-kajal uppercase">
        {group.label}
      </legend>
      <ul>{rows(group.values)}</ul>
      {group.more.length > 0 ? (
        <details
          className="group/more"
          open={group.more.some((value) => group.applied.includes(value.key))}
        >
          <summary
            className={`${flushLink} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
          >
            <span className="group-open/more:hidden">Show {group.more.length} more</span>
            <span className="hidden group-open/more:inline">Show fewer</span>
          </summary>
          <ul>{rows(group.more)}</ul>
        </details>
      ) : null}
    </fieldset>
  )
}
