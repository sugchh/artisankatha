import { FACET_KEYS } from "@artisankatha/shared"
import { XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useRef, useState, type RefObject } from "react"

import { FacetGroup } from "@/components/listing/facet-group"
import type { FilterSheetData } from "@/components/listing/filter-control"
import { buttonVariants } from "@/components/ui/button-variants"
import { Checkbox } from "@/components/ui/choice"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"
import {
  appliedFilters,
  countAddress,
  filteredAddress,
  sameFilters,
  termOf,
  toggled,
  withoutBoxes,
  type AppliedFilters,
  type ListingCount,
} from "@/lib/listing"

// The filter sheet behind the Filters pill below 1,440 px (DESIGN.md, Filters and Sheets and
// drawers): a bottom sheet titled "Filters", with the listing's line beside it ("Home and living,
// 34 pieces", or the term of a search in quotes), and a Close, "Close filters", plain on a phone
// and ringed from 768 px. Then the panel's groups in 48 px rows, scrolling: one column on a phone,
// two from 768 px, three from 1,024 px. Then a footer under a 1 px jute rule: "Clear all filters"
// while anything is ticked, and the one haldi button, which counts what it will show: "Show 9
// diaries". A tick stays in the sheet until the button applies it, and asks the storefront's count
// route how many pieces it would show (ADR 0065). The button names the answer, and a polite status
// says it again. At zero it reads "No pieces match" and does nothing. Closing the sheet any other
// way drops the ticks, and it opens next time on what the address applies. The button closes the
// sheet, the focus goes back to the pill, and the router asks for the new address (ADR 0064).
// filter-control.tsx fetches this module on demand, so it runs in the browser without a directive
// of its own.

/** The sheet's ticks, and what the button counts for them. */
type Draft = Readonly<{
  filters: AppliedFilters
  /** What the ticks would show: the last count read, or null when it couldn't be read. */
  count: ListingCount | null
  /** Whether a newer count is on its way. Until it lands, the button keeps the last number. */
  counting: boolean
}>

/** Whether the count route's answer holds a count. */
const isCount = (body: unknown): body is ListingCount =>
  typeof body === "object" &&
  body !== null &&
  "total" in body &&
  typeof body.total === "number" &&
  "label" in body &&
  typeof body.label === "string"

/** The button's words for a count. One the store couldn't read still applies the ticks. */
const buttonWords = (count: ListingCount | null) => count?.label ?? "Show pieces"

/** What a set of ticks would show, asked of the count route; null when it can't say. */
async function readCount(address: string, signal: AbortSignal): Promise<ListingCount | null> {
  try {
    const response = await fetch(address, { signal })
    const body: unknown = response.ok ? await response.json() : null
    return isCount(body) ? body : null
  } catch {
    // A later tick stopped this request, or no answer came: the button still applies the ticks.
    return null
  }
}

export function FilterSheet({
  open,
  onOpenChange,
  opener,
  groups,
  path,
  sort,
  count,
  context,
  scope,
  batch,
}: FilterSheetData & {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The Filters pill, which takes the focus back when the sheet closes. */
  opener: RefObject<HTMLElement | null>
}) {
  const router = useRouter()
  const body = useRef<HTMLDivElement>(null)
  const firstBox = () => body.current?.querySelector<HTMLElement>("input:enabled")
  const applied = appliedFilters(groups, batch)
  // Null until a box is ticked or unticked. Until then the sheet shows what the address applies,
  // and the button counts what the page shows.
  const [draft, setDraft] = useState<Draft | null>(null)
  const request = useRef<AbortController | null>(null)
  const chosen = draft?.filters ?? applied
  const anyChosen = FACET_KEYS.some((key) => chosen[key].length > 0)
  const shown = draft ? draft.count : count
  const nothing = shown?.total === 0

  const choose = async (filters: AppliedFilters) => {
    setDraft({ filters, count: shown, counting: true })
    request.current?.abort()
    const asked = new AbortController()
    request.current = asked
    const counted = await readCount(countAddress(scope, filters), asked.signal)
    // A later tick has asked again, or the sheet has closed: this answer names nothing.
    if (request.current !== asked) return
    setDraft({ filters, count: counted, counting: false })
  }

  const apply = () => {
    // "No pieces match" is aria-disabled: it keeps the focus, and a press does nothing.
    if (nothing) return
    onOpenChange(false)
    // The filters the address already applies ask for nothing.
    if (sameFilters(chosen, applied)) return
    // The page keeps its place, so the pill stays where it was, with the focus back on it.
    router.push(filteredAddress(path, chosen, sort, termOf(scope)), { scroll: false })
  }
  // Once the sheet has closed, by any way, the next opening starts on what the address applies.
  const forget = (opened: boolean) => {
    if (opened) return
    request.current?.abort()
    request.current = null
    setDraft(null)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={forget}>
      <SheetContent side="bottom" initialFocus={() => firstBox() ?? true} finalFocus={opener}>
        <div className="mx-auto flex min-h-0 w-full max-w-page flex-1 flex-col">
          <div className="flex min-h-13 shrink-0 items-center justify-between gap-3 pr-3 pl-5 md:pt-1.5 md:pr-6 md:pl-8">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
              <SheetTitle>Filters</SheetTitle>
              {/* A search's line quotes its term, and one long word of it breaks. */}
              <p className="min-w-0 text-small wrap-anywhere text-dust">{context}</p>
            </div>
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
                    onChange={() => void choose(toggled(groups, chosen, group.key, value.key))}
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
                  void choose(withoutBoxes(chosen))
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
              aria-disabled={nothing || undefined}
              aria-busy={draft?.counting || undefined}
              onClick={apply}
              className={`${buttonVariants({ size: "lg" })} min-w-fit flex-1 md:ml-auto md:w-80 md:flex-none`}
            >
              {buttonWords(shown)}
            </button>
          </div>
          {/* Says the button's words once a count lands, so a screen reader hears each one. */}
          <p role="status" className="sr-only">
            {draft && !draft.counting ? buttonWords(draft.count) : ""}
          </p>
        </div>
      </SheetContent>
    </Sheet>
  )
}
