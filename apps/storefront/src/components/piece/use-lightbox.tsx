import { Maximize2Icon } from "lucide-react"
import { useRef, useState, type MouseEvent } from "react"

import { buttonVariants } from "@/components/ui/button-variants"
import { useOnDemand } from "@/lib/on-demand"
import type { GalleryPhoto } from "@/lib/product"

// The lightbox, with Base UI's Dialog under it, is a module of its own, fetched when a shopper
// first reaches for "View larger" or a photograph, by pointer or by focus (ADR 0069).
const loadViewer = () => import("@/components/piece/gallery-viewer")

// View larger, under a piece's photograph (DESIGN.md, Gallery caption row): a link's look, its
// words in Body 700 neem, underlined, 8 px after a 20 px Maximize drawing, on a 44 px row. It comes
// after the caption in the figure's row. The -mx-2 undoes the link's 8 px at each side: its words
// end on the photograph's right edge, or on a line of its own its drawing starts on the content's
// left edge, and only its target hangs past them. With no script it hides, since it could open
// nothing.
const VIEW_LARGER = `${buttonVariants({ variant: "link" })} order-2 -mx-2 mt-2 noscript:hidden`

/**
 * What opens a piece's lightbox, for an island that draws its photographs: View larger, the props
 * of a photograph that is such a button itself, and the lightbox, drawn once its module has come. A
 * press keeps the control that was pressed, so the focus goes back to it when the lightbox closes.
 */
export function useLightbox(photos: readonly GalleryPhoto[], title: string) {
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
      // Named by the photograph's own alt text, as the old store's photographs are.
      "aria-label": `View larger: ${photos[slide]?.alt ?? title}`,
      className: "block w-full cursor-zoom-in noscript:cursor-auto",
    }) as const

  /** View larger on one photograph, the keyboard's way in, named by its words. */
  const viewLarger = (slide: number) => (
    <button {...opens(slide)} className={VIEW_LARGER}>
      <Maximize2Icon size={20} aria-hidden="true" focusable="false" />
      View larger
    </button>
  )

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

  return { viewLarger, photo, lightbox }
}
