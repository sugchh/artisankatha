import { SlidersHorizontalIcon } from "lucide-react"

import { FACET_PANEL_ID } from "@/components/listing/facet-panel"
import { FilterControl, type FilterSheetData } from "@/components/listing/filter-control"
import { toolbarPillStyles } from "@/components/listing/toolbar-pill"

// The Filters pill (DESIGN.md, Filters), below 1,440 px beside Sort: the toolbar's pill in a kajal
// edge, a 20 px sliders icon, "Filters" at 700, and while filters apply their number in a 20 px
// kajal disc. The server writes it as a native disclosure with nothing inside: opening it shows the
// facet panel under the toolbar (the `facet-panel` rule in theme.css), so it needs no script. Once
// the page's scripts run, the island (filter-control.tsx) makes the same pill the button of the
// filter sheet (ADR 0064). Khadi while open. From 1,440 px the panel stands beside the cards, and
// the pill hides. The words, the icon and the classes all live here, so the island carries no
// markup it doesn't use.
const PILL = `${toolbarPillStyles} border-kajal leading-5 font-bold in-open:bg-khadi aria-expanded:bg-khadi`

function PillLabel({ applied }: { applied: number }) {
  return (
    <>
      <SlidersHorizontalIcon
        size={20}
        className="size-5 shrink-0"
        aria-hidden="true"
        focusable="false"
      />
      {/* The space keeps the pill's words "Filters 1", as its name holds them. */}
      Filters{" "}
      {applied > 0 ? (
        <span
          aria-hidden="true"
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-pill bg-kajal text-label text-cotton tabular-nums"
        >
          {applied}
        </span>
      ) : null}
    </>
  )
}

/** The listing's Filters pill, with how many values the panel applies, and the sheet's data. */
export function Filters({ applied, sheet }: { applied: number; sheet: FilterSheetData }) {
  // The pill's name says what the disc's number counts.
  const name = applied > 0 ? `Filters, ${applied} applied` : "Filters"
  return (
    <div className="xl:hidden">
      <FilterControl
        className={PILL}
        accessibleName={name}
        label={<PillLabel applied={applied} />}
        sheet={sheet}
      >
        <details data-filters-toggle="">
          <summary aria-label={name} aria-controls={FACET_PANEL_ID} className={PILL}>
            <PillLabel applied={applied} />
          </summary>
        </details>
      </FilterControl>
    </div>
  )
}
