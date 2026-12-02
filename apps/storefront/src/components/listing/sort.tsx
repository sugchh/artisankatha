import { CATALOG_SORTS, type CatalogSort } from "@artisankatha/shared"
import { ChevronDownIcon } from "lucide-react"
import { useId } from "react"

import { toolbarPillStyles } from "@/components/listing/toolbar-pill"
import { buttonVariants } from "@/components/ui/button-variants"
import { Radio } from "@/components/ui/choice"
import { menuListStyles, menuRowStyles } from "@/components/ui/menu-styles"

// Sort (DESIGN.md, Sort), as the server writes it: a disclosure that needs no script. The pill is
// its summary. It opens a list of the three sort orders as radios, the current one checked, over a
// "Sort" button. The radios are fields of the listing's form, so the button submits them and the
// sort order lands in the address (ADR 0057). A Server Component: none of this goes to the browser
// as script.

/** What a shopper reads for each sort order. */
const SORT_LABELS: Readonly<Record<CatalogSort, string>> = {
  newest: "Newest",
  price_asc: "Price, low to high",
  price_desc: "Price, high to low",
}

// The toolbar's pill in a sutli edge. `group/sort` sits on the details, so the chevron can turn
// while it is open.
const PILL = `${toolbarPillStyles} border-sutli`

// The list hangs under the pill, from the pill's right edge. It is 240 px wide, and never wider
// than a phone's screen less its two margins: with the text at twice its size the list would be
// 480 px, and would run off a 360 px screen's left edge.
const LIST = `${menuListStyles} absolute top-full right-0 z-10 mt-2 max-w-[calc(100vw-2.5rem)]`

// A row is the radio's label, so the whole 44 px row is the target. The chosen row is haldi-soft
// at 700, read from the radio's own state.
const ROW = `${menuRowStyles} cursor-pointer hover:bg-khadi has-checked:bg-haldi-soft has-checked:font-bold`

/** The listing's Sort for its current sort order. It goes inside the listing's form. */
export function Sort({ sort }: { sort: CatalogSort }) {
  // One id for this Sort, so each label names its radio, and two listings never share an id.
  // React forbids useId in an async Server Component, and Sort isn't async.
  const id = useId()
  return (
    <details className="group/sort relative">
      <summary className={PILL}>
        <span className="text-dust">Sort</span>{" "}
        <span className="font-bold">{SORT_LABELS[sort]}</span>
        <ChevronDownIcon
          size={20}
          className="size-5 shrink-0 group-open/sort:rotate-180"
          aria-hidden="true"
          focusable="false"
        />
      </summary>
      <fieldset className={LIST}>
        <legend className="sr-only">Sort by</legend>
        {CATALOG_SORTS.map((value) => (
          <label key={value} htmlFor={`${id}-${value}`} className={ROW}>
            <Radio
              id={`${id}-${value}`}
              name="sort"
              value={value}
              defaultChecked={value === sort}
            />
            {SORT_LABELS[value]}
          </label>
        ))}
        <button type="submit" className={`${buttonVariants({ variant: "outline" })} mt-1`}>
          Sort
        </button>
      </fieldset>
    </details>
  )
}
