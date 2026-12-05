import { useRef, useState, type MouseEvent } from "react"

import { useOnDemand } from "@/lib/on-demand"

// The lightbox, with Base UI's Dialog under it, is a module of its own, fetched when a shopper
// first reaches for "View larger" or a photograph, by pointer or by focus (ADR 0069).
const loadViewer = () => import("@/components/piece/gallery-viewer")

/**
 * What opens a piece's lightbox, for an island that draws its photographs: the props of a button
 * that opens it on a photograph, those of a photograph that is such a button itself, and the
 * lightbox, drawn once its module has come. A press keeps the control that was pressed, so the
 * focus goes back to it when the lightbox closes.
 */
export function useLightbox(photos: readonly string[], title: string) {
  const opener = useRef<HTMLElement>(null)
  const viewer = useOnDemand(loadViewer)
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState(0)

  /** A button that opens the lightbox on one photograph. Pointer and focus start the fetch early. */
  const opens = (slide: number) =>
    ({
      type: "button",
      "aria-haspopup": "dialog",
      onPointerEnter: viewer.warm,
      onFocus: viewer.warm,
      onClick: async (event: MouseEvent<HTMLElement>) => {
        opener.current = event.currentTarget
        setStart(slide)
        setOpen(await viewer.fetch())
      },
    }) as const

  /** A photograph that opens the lightbox: a pointer's way in, out of the tab order. */
  const photo = (slide: number) =>
    ({
      ...opens(slide),
      tabIndex: -1,
      "aria-label": `View larger: ${title}`,
      className: "block w-full cursor-zoom-in noscript:cursor-auto",
    }) as const

  const lightbox = viewer.module ? (
    <viewer.module.GalleryViewer
      photos={photos}
      title={title}
      start={start}
      open={open}
      onOpenChange={setOpen}
      opener={opener}
    />
  ) : null

  return { opens, photo, lightbox }
}
