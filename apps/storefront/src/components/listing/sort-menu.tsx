import type { CatalogSort } from "@artisankatha/shared"
import { useRouter } from "next/navigation"
import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react"

import type { SortOption } from "@/components/listing/sort-control"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"

// The sort menu behind the Sort pill from 1,440 px (DESIGN.md, Sort; ADR 0059): 8 px under the
// pill and aligned to its end, the three sort orders as radio rows, the arrow keys moving the
// highlight, and Enter or a press choosing one. Choosing closes the menu, the focus goes back to
// the pill, and the router asks for the new address. Below 1,440 px the pill opens the sort sheet,
// sort-picker.tsx. Each is a module of its own, so a phone never fetches the menu's code.
// sort-control.tsx fetches this module on demand, so it runs in the browser without a directive
// of its own.

/** How long the menu stays open after a choice, so the shopper sees the check move (ADR 0059). */
const CHECK_SHOWN_MS = 300

export function SortMenu({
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
  /** The Sort pill: the menu's anchor, and where the focus goes back when the menu closes. */
  opener: RefObject<HTMLElement | null>
}) {
  const router = useRouter()
  const menu = useRef<HTMLDivElement>(null)
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(closing.current), [])

  const openChange = (next: boolean) => {
    clearTimeout(closing.current)
    onOpenChange(next)
  }
  // Another sort order moves the check at once and asks for its page, and the menu closes 300 ms
  // later. A second choice in that time asks for its own page, which the router shows in place of
  // the first, and starts the wait again. The chosen order closes the menu at once.
  const choose = (next: CatalogSort) => {
    clearTimeout(closing.current)
    const address = addressFor(next)
    // The page keeps its place, so the pill stays where it was, with the focus back on it.
    if (address) router.push(address, { scroll: false })
    closing.current = setTimeout(() => onOpenChange(false), CHECK_SHOWN_MS)
  }
  // Base UI sends the focus out of a menu through its own trigger, and the pill is a plain button.
  // So Tab and Shift+Tab close the menu here, and the focus goes back to the pill.
  const closeOnTab = (event: KeyboardEvent) => {
    if (event.key !== "Tab") return
    event.preventDefault()
    openChange(false)
  }
  // The menu opens on the chosen order, as a native select does, so the arrow keys start there.
  const startOnChosen = (opened: boolean) => {
    if (opened) menu.current?.querySelector<HTMLElement>("[data-checked]")?.focus()
  }

  return (
    <DropdownMenu open={open} onOpenChange={openChange} onOpenChangeComplete={startOnChosen}>
      <DropdownMenuContent
        ref={menu}
        anchor={opener}
        finalFocus={opener}
        onKeyDown={closeOnTab}
        aria-label="Sort by"
      >
        <DropdownMenuRadioGroup defaultValue={value} onValueChange={choose}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              closeOnClick={option.value === value}
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
