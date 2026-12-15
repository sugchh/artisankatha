"use client"
// All types opens its sheet, and takes the focus back when it closes, in the browser.

import { useRef, useState, type ReactNode } from "react"

import { useOnDemand } from "@/lib/on-demand"

// All types, the last tile of the Shop by type rail (type-rail.tsx). The tile is a button, all that
// the page's first load holds: the sheet it opens (type-sheet.tsx), with Base UI's Dialog under it,
// is a module of its own, fetched when a shopper first reaches for the tile, by pointer or by
// focus. The server draws the tile's icon and words, and every type of the sheet, so this island
// holds no icon and no list. React keeps what the sheet holds as data until it opens, so none of
// its photographs is in the page before then.
const loadSheet = () => import("@/components/listing/type-sheet")

export function AllTypesControl({
  className,
  label,
  children,
}: {
  /** The tile's classes, which the rail's other tiles wear too. */
  className: string
  /** The tile's icon and words, drawn by the server. */
  label: ReactNode
  /** What the sheet holds: every type, drawn by the server. */
  children: ReactNode
}) {
  const button = useRef<HTMLButtonElement>(null)
  const sheet = useOnDemand(loadSheet)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={sheet.warm}
        onFocus={sheet.warm}
        onClick={async () => setOpen(await sheet.fetch())}
        className={className}
      >
        {label}
      </button>
      {sheet.module ? (
        <sheet.module.TypeSheet open={open} onOpenChange={setOpen} opener={button}>
          {children}
        </sheet.module.TypeSheet>
      ) : null}
    </>
  )
}
