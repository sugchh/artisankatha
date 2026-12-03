import { buttonVariants, flushLink } from "@/components/ui/button-variants"
import { Checkbox } from "@/components/ui/choice"
import { pieceNoun } from "@/lib/copy"
import type { PanelFacet, PanelValue } from "@/lib/listing"

// The facet panel (DESIGN.md, Filters): the filters as checkboxes, fields of the listing's GET
// form, so a shopper filters without a script. "Show pieces" submits the form, and the address
// carries each ticked box as `type=diary`. From 1,440 px the panel stands beside the cards. Below
// it the panel waits behind the Filters pill (filters.tsx), and the `facet-panel` rule in
// theme.css shows it under the toolbar while the pill is open. It is a search landmark named
// Filters, so a screen reader can jump to it (ADR 0062).

/** The panel's id, which the Filters pill names as what it opens. */
export const FACET_PANEL_ID = "listing-filters"

/**
 * One value's row: the whole 44 px row is the checkbox's label. The value's name at 700 while
 * ticked and in dust while it has no pieces, then its count in a 32 px slot at the right. The space
 * between the two spans makes the box's name "Diary 9 pieces", not "Diary9 pieces".
 */
function ValueRow({ group, value }: { group: PanelFacet; value: PanelValue }) {
  return (
    <li>
      <label className="group/row flex min-h-11 cursor-pointer items-center gap-3 has-disabled:cursor-default">
        <Checkbox
          name={group.key}
          value={value.key}
          defaultChecked={group.applied.includes(value.key)}
          disabled={value.disabled}
        />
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

/**
 * A group: a fieldset under the facet's name in capitals, then a row for each value. Past six
 * values the rest wait in a native disclosure, "Show 8 more", which reads "Show fewer" once open,
 * and starts open when one of the rest is ticked.
 */
function FacetGroup({ group }: { group: PanelFacet }) {
  return (
    <fieldset data-facet={group.key} className="min-w-0">
      <legend className="flex min-h-7 items-center text-label text-kajal uppercase">
        {group.label}
      </legend>
      <ul>
        {group.values.map((value) => (
          <ValueRow key={value.key} group={group} value={value} />
        ))}
      </ul>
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
          <ul>
            {group.more.map((value) => (
              <ValueRow key={value.key} group={group} value={value} />
            ))}
          </ul>
        </details>
      ) : null}
    </fieldset>
  )
}

/** The listing's filters: each group, then the button that sends them. It goes inside the form. */
export function FacetPanel({ groups }: { groups: readonly PanelFacet[] }) {
  return (
    <search
      id={FACET_PANEL_ID}
      aria-label="Filters"
      data-facet-panel=""
      className="facet-panel mt-6 xl:mt-0"
    >
      <div className="flex flex-col gap-8">
        {groups.map((group) => (
          <FacetGroup key={group.key} group={group} />
        ))}
      </div>
      <button type="submit" className={`${buttonVariants()} mt-6`}>
        Show pieces
      </button>
    </search>
  )
}
