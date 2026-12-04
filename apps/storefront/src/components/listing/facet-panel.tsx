import { FacetGroup } from "@/components/listing/facet-group"
import { buttonVariants } from "@/components/ui/button-variants"
import { Checkbox } from "@/components/ui/choice"
import type { PanelFacet } from "@/lib/listing"

// The facet panel (DESIGN.md, Filters): the filters as checkboxes, fields of the listing's GET
// form, so a shopper filters without a script. "Show pieces" submits the form, and the address
// carries each ticked box as `type=diary`. From 1,440 px the panel stands beside the cards. Below
// it the panel waits behind the Filters pill (filters.tsx): without scripts the `facet-panel` rule
// in theme.css shows it under the toolbar while the pill is open, and with them the pill opens the
// filter sheet instead (ADR 0064). From 1,440 px, once the scripts run, a tick applies at once
// (facet-panel-live.tsx), so "Show pieces" hides (ADR 0066). It is a search landmark named Filters,
// so a screen reader can jump to it (ADR 0062).

/** The panel's id, which the Filters pill names as what it opens. */
export const FACET_PANEL_ID = "listing-filters"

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
          <FacetGroup
            key={group.key}
            group={group}
            rowClassName="min-h-11"
            box={(value) => (
              <Checkbox
                name={group.key}
                value={value.key}
                defaultChecked={group.applied.includes(value.key)}
                disabled={value.disabled}
              />
            )}
          />
        ))}
      </div>
      <button type="submit" className={`${buttonVariants()} mt-6 in-data-panel-live:hidden`}>
        Show pieces
      </button>
    </search>
  )
}
