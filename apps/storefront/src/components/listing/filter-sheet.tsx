import { XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useRef, useState, type RefObject } from "react"

import { FacetGroup } from "@/components/listing/facet-group"
import type { FilterSheetData } from "@/components/listing/filter-control"
import { buttonVariants } from "@/components/ui/button-variants"
import { Checkbox } from "@/components/ui/choice"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"
import {
  NO_FILTERS,
  appliedFilters,
  filteredAddress,
  sameFilters,
  toggled,
  type AppliedFilters,
} from "@/lib/listing"

// The filter sheet behind the Filters pill below 1,440 px (DESIGN.md, Filters and Sheets and
// drawers): a bottom sheet titled "Filters" with a Close, "Close filters", plain on a phone and
// ringed from 768 px. Then the panel's groups in 48 px rows, scrolling: one column on a phone, two
// from 768 px, three from 1,024 px. Then a footer under a 1 px jute rule: "Clear all filters" while
// anything is ticked, and the one haldi button, "Show pieces". A tick stays in the sheet until
// "Show pieces" applies it. Closing the sheet any other way drops the ticks, and it opens next time
// on what the address applies. "Show pieces" closes the sheet, the focus goes back to the pill, and
// the router asks for the new address (ADR 0064). filter-control.tsx fetches this module on demand,
// so it runs in the browser without a directive of its own.

export function FilterSheet({
  open,
  onOpenChange,
  opener,
  groups,
  path,
  sort,
}: FilterSheetData & {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The Filters pill, which takes the focus back when the sheet closes. */
  opener: RefObject<HTMLElement | null>
}) {
  const router = useRouter()
  const body = useRef<HTMLDivElement>(null)
  const firstBox = () => body.current?.querySelector<HTMLElement>("input:enabled")
  const applied = appliedFilters(groups)
  // Null until a box is ticked or unticked. Until then the sheet shows what the address applies.
  const [choices, setChoices] = useState<AppliedFilters | null>(null)
  const chosen = choices ?? applied
  const anyChosen = chosen.type.length > 0 || chosen.price.length > 0

  const apply = () => {
    onOpenChange(false)
    // The filters the address already applies ask for nothing.
    if (sameFilters(chosen, applied)) return
    // The page keeps its place, so the pill stays where it was, with the focus back on it.
    router.push(filteredAddress(path, chosen, sort), { scroll: false })
  }
  // Once the sheet has closed, by any way, the next opening starts on what the address applies.
  const forget = (opened: boolean) => {
    if (!opened) setChoices(null)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={forget}>
      <SheetContent side="bottom" initialFocus={() => firstBox() ?? true} finalFocus={opener}>
        <div className="mx-auto flex min-h-0 w-full max-w-page flex-1 flex-col">
          <div className="flex min-h-13 shrink-0 items-center justify-between gap-3 pr-3 pl-5 md:pt-1.5 md:pr-6 md:pl-8">
            <SheetTitle>Filters</SheetTitle>
            <SheetClose
              aria-label="Close filters"
              className={`${buttonVariants({ variant: "plain", size: "icon" })} md:border-sutli`}
            >
              <XIcon size={20} focusable="false" />
            </SheetClose>
          </div>
          <div
            ref={body}
            className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 pt-3 pb-6 md:grid md:grid-cols-2 md:content-start md:gap-x-10 md:px-8 lg:grid-cols-3"
          >
            {groups.map((group) => (
              <FacetGroup
                key={group.key}
                group={group}
                rowClassName="min-h-12"
                box={(value) => (
                  <Checkbox
                    checked={chosen[group.key].includes(value.key)}
                    disabled={value.disabled}
                    onChange={() => setChoices(toggled(groups, chosen, group.key, value.key))}
                  />
                )}
              />
            ))}
          </div>
          {/* The two keep their words on one line, side by side, or a row each once they can't. */}
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-jute px-4 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] md:gap-6 md:px-8">
            {anyChosen ? (
              <button
                type="button"
                onClick={() => {
                  setChoices(NO_FILTERS)
                  // The button leaves with the last tick, so the focus goes to the first box.
                  firstBox()?.focus()
                }}
                className={buttonVariants({ variant: "link" })}
              >
                Clear all filters
              </button>
            ) : null}
            <button
              type="button"
              onClick={apply}
              className={`${buttonVariants({ size: "lg" })} min-w-fit flex-1 md:ml-auto md:w-80 md:flex-none`}
            >
              Show pieces
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
