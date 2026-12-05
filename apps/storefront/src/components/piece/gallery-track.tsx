"use client"

import { useRef, useState, type MouseEvent, type ReactNode } from "react"

import { DotPager } from "@/components/piece/dot-pager"
import { flushLink } from "@/components/ui/button-variants"
import { useOnDemand } from "@/lib/on-demand"
import { photoName } from "@/lib/slide-track"
import { useSlideTrack } from "@/lib/use-slide-track"

// The lightbox, with Base UI's Dialog under it, is a module of its own, fetched when a shopper
// first reaches for "View larger" or a photograph, by pointer or by focus (ADR 0069).
const loadViewer = () => import("@/components/piece/gallery-viewer")

/**
 * The gallery's island, over the row of photographs: dots under it below 640 px, a row of
 * thumbnails under it to 1,023 px, a column of them at its left from 1,024 px, and the place said
 * once the row comes to rest. The browser still scrolls and snaps the row under a swipe or the
 * arrow keys, with or without this script. The photographs come drawn from the server, so the
 * island holds no image code, and its classes are joined as written (ADR 0068). "View larger" and
 * each photograph open the lightbox on the photograph shown.
 */
export function GalleryTrack({
  photos,
  title,
  slides,
  thumbnails,
}: {
  /** The photographs' addresses, for the lightbox to draw. */
  photos: readonly string[]
  title: string
  slides: readonly ReactNode[]
  thumbnails: readonly ReactNode[]
}) {
  const count = slides.length
  const { track, show, row } = useSlideTrack(count)
  const opener = useRef<HTMLElement>(null)
  const viewer = useOnDemand(loadViewer)
  const [viewing, setViewing] = useState(false)
  const [start, setStart] = useState(0)

  /** Opens the lightbox on a photograph, and keeps the control that opened it for the focus. */
  const view = async (event: MouseEvent<HTMLElement>, slide: number) => {
    opener.current = event.currentTarget
    setStart(slide)
    setViewing(await viewer.fetch())
  }
  const trigger = {
    type: "button",
    "aria-haspopup": "dialog",
    onPointerEnter: viewer.warm,
    onFocus: viewer.warm,
  } as const

  /** The thumbnails, a button each, the one shown inside a 2 px kajal ring. */
  const thumbnailButtons = (place: string) => (
    <div className={`${place} noscript:hidden`}>
      {thumbnails.map((thumbnail, index) => (
        <button
          key={index}
          type="button"
          aria-label={photoName(index, count)}
          aria-current={index === track.shown ? "true" : undefined}
          onClick={() => show(index)}
          className={`shrink-0 touch-manipulation rounded-md border-2 bg-cotton p-0.75 ${
            index === track.shown ? "border-kajal" : "border-transparent"
          }`}
        >
          {thumbnail}
        </button>
      ))}
    </div>
  )

  return (
    <div className="lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start lg:gap-x-3">
      {/* From 1,024 px the column stands before the row, in the tab order as on screen. */}
      {thumbnailButtons("hidden lg:flex lg:flex-col lg:gap-3")}
      <section
        {...row}
        aria-roledescription="carousel"
        aria-label="Photos"
        // The row takes the focus, so the arrow keys can scroll it.
        tabIndex={0}
        // The dots and thumbnails mark the place, so the scrollbar hides, unless the script is off.
        className="flex touch-manipulation snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-md [scrollbar-width:none] motion-safe:scroll-smooth noscript:[scrollbar-width:auto]"
      >
        {slides.map((slide, index) => (
          <div
            key={index}
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} of ${count}`}
            className="w-full shrink-0 snap-center"
          >
            {/* A pointer's way in, out of the tab order: "View larger" is the keyboard's. */}
            <button
              {...trigger}
              tabIndex={-1}
              aria-label={`View larger: ${title}`}
              onClick={(event) => view(event, index)}
              className="block w-full cursor-zoom-in noscript:cursor-auto"
            >
              {slide}
            </button>
          </div>
        ))}
      </section>
      <DotPager
        count={count}
        shown={track.shown}
        show={show}
        tone="cotton"
        className="mt-3 sm:hidden noscript:hidden"
      />
      <button
        {...trigger}
        onClick={(event) => view(event, track.shown)}
        className={`${flushLink} mt-2 noscript:hidden lg:col-start-2 lg:justify-self-start`}
      >
        View larger
      </button>
      {thumbnailButtons("mt-3 hidden flex-wrap gap-3 sm:flex lg:hidden")}
      <p role="status" className="sr-only">
        {track.rested === null ? "" : photoName(track.rested, count)}
      </p>
      {viewer.module ? (
        <viewer.module.GalleryViewer
          photos={photos}
          title={title}
          start={start}
          open={viewing}
          onOpenChange={setViewing}
          opener={opener}
        />
      ) : null}
    </div>
  )
}
