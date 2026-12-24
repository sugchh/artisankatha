import type { AboutPhotograph } from "@artisankatha/shared"
import { Popover } from "@medusajs/ui"
import { useRef, useState } from "react"

import { photographId, type EditedAbout } from "../../lib/about-editor"
import { PhotographPicker } from "./photograph-picker"
import { PhotographPopover } from "./photograph-popover"

import "./photograph.css"

type Photographs = EditedAbout["photographs"]

/**
 * What fills one of the drawing's six frames, cropped as the store crops it, or an empty frame. A
 * press opens its alt text, its place in the order and Replace, which opens the picker.
 */
export function Photograph({
  at,
  photograph,
  copiesAt,
  onChange,
}: {
  at: number
  photograph: AboutPhotograph | null
  /** What goes before its address for its small copy. */
  copiesAt: string
  /** Puts other photographs on the page, made from the six that are there. */
  onChange: (change: (now: Photographs) => Photographs) => void
}) {
  const [picking, setPicking] = useState(false)
  /** The place this photograph moved to, which takes the focus once the popover has closed. */
  const movedTo = useRef<number | null>(null)
  const put = (chosen: AboutPhotograph) =>
    onChange((now) => now.map((other, place) => (place === at ? chosen : other)))
  const moveTo = (to: number) => {
    movedTo.current = to
    onChange((now) =>
      now.map((other, place) => (place === at ? now[to] : place === to ? now[at] : other))
    )
  }
  return (
    <>
      <Popover>
        <Popover.Trigger asChild>
          <button
            type="button"
            id={photographId(at)}
            className="about-photograph-button"
            aria-label={`Photograph ${at + 1}, ${photograph ? photograph.alt || "no alt text" : "empty"}`}
            data-empty={!photograph || undefined}
          >
            {photograph && (
              // Dragged onto a place's words, it would leave its address among them.
              <img
                src={copiesAt + photograph.url}
                alt={photograph.alt}
                draggable={false}
                className="about-photograph"
              />
            )}
          </button>
        </Popover.Trigger>
        <PhotographPopover
          at={at}
          photograph={photograph}
          onAltText={(alt) => photograph && put({ ...photograph, alt })}
          onReplace={() => setPicking(true)}
          onMove={moveTo}
          onCloseAutoFocus={(event) => {
            if (movedTo.current === null) return
            event.preventDefault()
            document.getElementById(photographId(movedTo.current))?.focus()
            movedTo.current = null
          }}
        />
      </Popover>
      {picking && (
        <PhotographPicker
          at={at}
          copiesAt={copiesAt}
          onChoose={(chosen) => {
            put(chosen)
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}
