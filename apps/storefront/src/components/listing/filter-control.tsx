"use client"
// The Filters pill opens the filter sheet below 1,440 px, once the page's scripts run.

import type { CatalogSort } from "@artisankatha/shared"
import { useRef, useState, type ReactNode } from "react"

import type { ListingCount, ListingScope, PanelFacet } from "@/lib/listing"
import { useMediaQuery, WIDE_SCREEN } from "@/lib/media-query"
import { useOnDemand } from "@/lib/on-demand"

// The server writes the Filters pill as a disclosure that needs no script (filters.tsx). Once the
// page's scripts run, this island draws a button in its place, with the same classes and words, so
// nothing moves. The button opens the filter sheet, a module of its own (filter-sheet.tsx), fetched
// when a shopper first reaches for the button, by pointer or by focus, so it is in no page's first
// load (ADR 0064). From 1,440 px the pill hides and the panel stands beside the cards.
const loadSheet = () => import("@/components/listing/filter-sheet")

/** What the server hands the filter sheet: plain data, no functions. */
export type FilterSheetData = Readonly<{
  /** The panel's groups, each with the values the address applies. */
  groups: readonly PanelFacet[]
  /**
   * The listing's own path: "Show pieces" asks for an address that starts there. The server hands
   * it over, so the address never comes from a URL the browser resolved.
   */
  path: string
  /** The listing's sort order, which "Show pieces" keeps. */
  sort: CatalogSort
  /** What the listing shows now, and the button's words for it, until a tick asks again. */
  count: ListingCount
  /** The line under the sheet's title: "Home and living, 34 pieces". */
  context: string
  /** What the listing holds before any filter: the count route counts within it. */
  scope: ListingScope
  /** The batch the listing holds, which "Show pieces" and the count keep. Null for none. */
  batch: string | null
}>

export function FilterControl({
  className,
  accessibleName,
  label,
  sheet,
  children,
}: {
  /** The pill's classes, which the server's disclosure wears too. */
  className: string
  /** The button's name: "Filters, 2 applied". */
  accessibleName: string
  /** The pill's icon, words and number, drawn by the server. */
  label: ReactNode
  sheet: FilterSheetData
  /** The server's disclosure, shown until this island runs. */
  children: ReactNode
}) {
  // Null in the server's HTML and while the page hydrates.
  const wide = useMediaQuery(WIDE_SCREEN)
  const button = useRef<HTMLButtonElement>(null)
  const loaded = useOnDemand(loadSheet)
  const [open, setOpen] = useState(false)
  // A window that grows to 1,440 px closes the sheet: the panel beside the cards takes its place.
  // This adjusts state during the draw, as React's docs do for a changed value.
  if (open && wide) setOpen(false)

  if (wide === null) return children

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={accessibleName}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={loaded.warm}
        onFocus={loaded.warm}
        onClick={async () => setOpen(await loaded.fetch())}
        className={className}
      >
        {label}
      </button>
      {loaded.module ? (
        <loaded.module.FilterSheet {...sheet} open={open} onOpenChange={setOpen} opener={button} />
      ) : null}
    </>
  )
}
