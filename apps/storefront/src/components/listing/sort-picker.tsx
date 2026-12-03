import type { CatalogSort } from "@artisankatha/shared"
import { XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useRef, type RefObject } from "react"

import type { SortOption } from "@/components/listing/sort-control"
import { buttonVariants } from "@/components/ui/button-variants"
import { radioMark } from "@/components/ui/choice"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"

// The sort sheet behind the Sort pill below 1,440 px (DESIGN.md, Sort and Sheets and drawers): a
// bottom sheet titled "Sort" with a plain Close, "Close sort", over the three sort orders as 56 px
// rows at the 12 px radius, each drawn with a radio's mark. The chosen row is haldi-soft at 700,
// and the focus starts on it. A row is a button that says whether it is the chosen order
// (aria-pressed), not a radio: an arrow key on a radio chooses it, and choosing here closes the
// sheet and reorders the page. So a keyboard shopper moves between rows with Tab and chooses with
// Enter or Space. Choosing closes the sheet, the focus goes back to the pill, and the router asks
// for the new address. From 1,440 px the pill opens the sort menu, sort-menu.tsx, in its place
// (ADR 0059). sort-control.tsx fetches each module on demand, so it runs in the browser without a
// directive of its own.
const ROW =
  "group/row focus-inset flex min-h-14 w-full items-center gap-3.5 rounded-thumb px-3.5 text-left text-body text-kajal transition-[color,background-color] hover:bg-khadi aria-pressed:bg-haldi-soft aria-pressed:font-bold"

export function SortPicker({
  open,
  onOpenChange,
  value,
  options,
  addressFor,
  opener,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: CatalogSort
  options: readonly SortOption[]
  /** The address a sort order asks for. */
  addressFor: (value: CatalogSort) => string | null
  /** The Sort pill, which takes the focus back when the sheet closes. */
  opener: RefObject<HTMLElement | null>
}) {
  const chosen = useRef<HTMLButtonElement>(null)
  const router = useRouter()
  const choose = (next: CatalogSort) => {
    onOpenChange(false)
    const address = next === value ? null : addressFor(next)
    // The page keeps its place, so the pill stays where it was, with the focus back on it.
    if (address) router.push(address, { scroll: false })
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" initialFocus={chosen} finalFocus={opener}>
        <div className="mx-auto w-full max-w-measure pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="flex min-h-13 items-center justify-between pr-3 pl-5">
            <SheetTitle>Sort</SheetTitle>
            <SheetClose
              aria-label="Close sort"
              className={buttonVariants({ variant: "plain", size: "icon" })}
            >
              <XIcon size={20} focusable="false" />
            </SheetClose>
          </div>
          <ul className="flex flex-col gap-1 px-4 pt-2">
            {options.map((option) => (
              <li key={option.value}>
                <button
                  ref={option.value === value ? chosen : undefined}
                  type="button"
                  aria-pressed={option.value === value}
                  onClick={() => choose(option.value)}
                  className={ROW}
                >
                  <span
                    aria-hidden="true"
                    className={`flex shrink-0 items-center justify-center ${radioMark.ring} group-aria-pressed/row:border-2 group-aria-pressed/row:border-kajal`}
                  >
                    <span className={`invisible ${radioMark.dot} group-aria-pressed/row:visible`} />
                  </span>
                  {option.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  )
}
