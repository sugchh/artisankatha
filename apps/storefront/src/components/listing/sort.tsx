import { CATALOG_SORTS, type CatalogSort } from "@artisankatha/shared"
import { ChevronDownIcon } from "lucide-react"
import { useId } from "react"

import { SortControl } from "@/components/listing/sort-control"
import { toolbarPillStyles } from "@/components/listing/toolbar-pill"
import { buttonVariants } from "@/components/ui/button-variants"
import { Radio } from "@/components/ui/choice"
import { menuListStyles, menuRowStyles } from "@/components/ui/menu-styles"
import { SORT_LABELS } from "@/lib/copy"

// Sort (DESIGN.md, Sort). The server writes it as a disclosure that needs no script: the pill is its
// summary, and it opens a list of the three sort orders as radios, the current one checked, over a
// "Sort" button. The radios are fields of the listing's form, so the button submits them and the
// sort order lands in the address (ADR 0057). Once the page's scripts run, sort-control.tsx draws
// the pill as a button that opens the sort menu or the sort sheet (ADR 0058, ADR 0059). The
// words, the classes and the list all live here, so the island carries no markup it doesn't use.

const SORT_OPTIONS = CATALOG_SORTS.map((value) => ({ value, label: SORT_LABELS[value] }))

// The toolbar's pill in a sutli edge. While the menu or the sheet is open the button wears the
// focus ring.
const PILL = `${toolbarPillStyles} border-sutli focus-open`

// The list hangs under the pill, from the pill's right edge. It is 240 px wide, and never wider
// than a phone's screen less its two margins: with the text at twice its size the list would be
// 480 px, and would run off a 360 px screen's left edge.
const LIST = `${menuListStyles} absolute top-full right-0 z-10 mt-2 max-w-[calc(100vw-2.5rem)]`

// A row is the radio's label, so the whole 44 px row is the target. The chosen row is haldi-soft
// at 700, read from the radio's own state.
const ROW = `${menuRowStyles} cursor-pointer hover:bg-khadi has-checked:bg-haldi-soft has-checked:font-bold`

/**
 * The pill's words: "Sort" in dust, the sort order at 700, and a chevron that turns up while the
 * list, the menu or the sheet is open. `group/sort` sits on the details and on the button.
 */
function PillLabel({ sort }: { sort: CatalogSort }) {
  return (
    <>
      <span className="text-dust">Sort</span> <span className="font-bold">{SORT_LABELS[sort]}</span>
      <ChevronDownIcon
        size={20}
        className="size-5 shrink-0 group-open/sort:rotate-180 group-aria-expanded/sort:rotate-180"
        aria-hidden="true"
        focusable="false"
      />
    </>
  )
}

/** Sort without the page's scripts: the pill opens the list of radios and the "Sort" button. */
function SortDisclosure({ sort }: { sort: CatalogSort }) {
  // One id for this Sort, so each label names its radio, and two listings never share an id.
  // React forbids useId in an async Server Component, and this one isn't async.
  const id = useId()
  return (
    <details className="group/sort relative">
      <summary className={PILL}>
        <PillLabel sort={sort} />
      </summary>
      <fieldset className={LIST}>
        <legend className="sr-only">Sort by</legend>
        {SORT_OPTIONS.map(({ value, label }) => (
          <label key={value} htmlFor={`${id}-${value}`} className={ROW}>
            <Radio
              id={`${id}-${value}`}
              name="sort"
              value={value}
              defaultChecked={value === sort}
            />
            {label}
          </label>
        ))}
        <button type="submit" className={`${buttonVariants({ variant: "outline" })} mt-1`}>
          Sort
        </button>
      </fieldset>
    </details>
  )
}

/** The listing's Sort for its current sort order. It goes inside the listing's form. */
export function Sort({
  sort,
  path,
}: {
  sort: CatalogSort
  /** The listing's own path, the form's action. */
  path: string
}) {
  return (
    <SortControl
      value={sort}
      path={path}
      options={SORT_OPTIONS}
      accessibleName={`Sort: ${SORT_LABELS[sort]}`}
      className={`group/sort ${PILL}`}
      label={<PillLabel sort={sort} />}
    >
      <SortDisclosure sort={sort} />
    </SortControl>
  )
}
