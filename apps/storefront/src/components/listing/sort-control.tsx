"use client"
// The Sort pill opens the sort sheet, and a sort order chosen there reorders the listing at once,
// in the browser.

import type { CatalogSort } from "@artisankatha/shared"
import { useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { sortedAddress } from "@/lib/listing"
import { useOnDemand } from "@/lib/on-demand"

// The server writes Sort as a disclosure that needs no script (sort.tsx). Once the page's scripts
// run, this island draws a button in its place, with the same classes and words, so nothing moves.
// The sheet is a module of its own, fetched when a shopper first reaches for the button, by pointer
// or by focus: it is in no page's first load. Choosing a sort order sends the router to the address
// the form would send, so the page changes without a full load and the focus stays on the pill
// (ADR 0058). The sheet holds the router, so a test that draws a page on the server needs none.
const loadPicker = () => import("@/components/listing/sort-picker")

// No outside store to watch: the two snapshots tell the server's HTML from the browser's.
const subscribe = () => () => {}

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
  // False in the server's HTML and while the page hydrates, true once this island runs.
  const scripted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )
  const button = useRef<HTMLButtonElement>(null)
  const picker = useOnDemand(loadPicker)
  const [open, setOpen] = useState(false)

  if (!scripted) return children

  // The address a sort order asks for: the listing's path with the form's fields and the new sort
  // order. Null for the sort order shown, which needs no new page.
  const addressFor = (next: CatalogSort): string | null => {
    const form = button.current?.form
    if (!form || next === value) return null
    return sortedAddress(path, new FormData(form), next)
  }

  return (
    <div>
      {/* The form's sort field, so a later field of the form (a filter) keeps the sort order. */}
      <input type="hidden" name="sort" value={value} />
      <button
        ref={button}
        type="button"
        aria-label={accessibleName}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={picker.warm}
        onFocus={picker.warm}
        onClick={async () => setOpen(await picker.fetch())}
        className={className}
      >
        {label}
      </button>
      {picker.module ? (
        <picker.module.SortPicker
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
