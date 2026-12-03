"use client"
// The Sort pill opens the sort menu from 1,440 px and the sort sheet below it, and a sort order
// chosen there reorders the listing at once, in the browser.

import type { CatalogSort } from "@artisankatha/shared"
import { useRef, useState, type ReactNode } from "react"

import { sortedAddress } from "@/lib/listing"
import { useMediaQuery, WIDE_SCREEN } from "@/lib/media-query"
import { useOnDemand } from "@/lib/on-demand"

// The server writes Sort as a disclosure that needs no script (sort.tsx). Once the page's scripts
// run, this island draws a button in its place, with the same classes and words, so nothing moves.
// From 1,440 px the button opens the sort menu, and below it the sort sheet (ADR 0059). Each is a
// module of its own, fetched when a shopper first reaches for the button, by pointer or by focus:
// neither is in a page's first load, and a phone never fetches the menu. Choosing a sort order
// sends the router to the address the form would send, so the page changes without a full load
// and the focus stays on the pill (ADR 0058). The modules hold the router, so a test that draws a
// page on the server needs none.
const loadMenu = () => import("@/components/listing/sort-menu")
const loadSheet = () => import("@/components/listing/sort-picker")

export type SortOption = Readonly<{ value: CatalogSort; label: string }>

export function SortControl({
  value,
  path,
  options,
  accessibleName,
  className,
  label,
  children,
}: {
  value: CatalogSort
  /**
   * The listing's own path, the form's action: a sort order's address starts there. The server
   * hands it over, so the address never comes from a URL the browser resolved.
   */
  path: string
  options: readonly SortOption[]
  /** The button's name: "Sort: Newest". */
  accessibleName: string
  /** The pill's classes, which the server's disclosure wears too. */
  className: string
  /** The pill's words and chevron, drawn by the server. */
  label: ReactNode
  /** The server's disclosure, shown until this island runs. */
  children: ReactNode
}) {
  // Whether Sort is a menu here: null in the server's HTML and while the page hydrates.
  const wide = useMediaQuery(WIDE_SCREEN)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useOnDemand(loadMenu)
  const sheet = useOnDemand(loadSheet)
  const [open, setOpen] = useState(false)
  // A window that crosses 1,440 px while the list is open closes it: the next press opens the
  // other one. This adjusts state during the draw, as React's docs do for a changed value.
  const [openWide, setOpenWide] = useState(wide)
  if (openWide !== wide) {
    setOpenWide(wide)
    setOpen(false)
  }

  if (wide === null) return children
  const picker = wide ? menu : sheet

  // The address a sort order asks for: the listing's path with the form's fields and the new sort
  // order. Null before the button is drawn.
  const addressFor = (next: CatalogSort): string | null => {
    const form = button.current?.form
    return form ? sortedAddress(path, new FormData(form), next) : null
  }

  return (
    <div>
      {/* The form's sort field, so a later field of the form (a filter) keeps the sort order. */}
      <input type="hidden" name="sort" value={value} />
      <button
        ref={button}
        type="button"
        aria-label={accessibleName}
        aria-haspopup={wide ? "menu" : "dialog"}
        aria-expanded={open}
        onPointerEnter={picker.warm}
        onFocus={picker.warm}
        onClick={async () => setOpen(await picker.fetch())}
        className={className}
      >
        {label}
      </button>
      {wide && menu.module ? (
        <menu.module.SortMenu
          open={open}
          onOpenChange={setOpen}
          value={value}
          options={options}
          addressFor={addressFor}
          opener={button}
        />
      ) : null}
      {!wide && sheet.module ? (
        <sheet.module.SortPicker
          open={open}
          onOpenChange={setOpen}
          value={value}
          options={options}
          addressFor={addressFor}
          opener={button}
        />
      ) : null}
    </div>
  )
}
