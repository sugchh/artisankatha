"use client"

import type { ReactNode } from "react"

import { DotPager } from "@/components/piece/dot-pager"
import { photoName } from "@/lib/slide-track"
import { useSlideTrack } from "@/lib/use-slide-track"

/**
 * The gallery's island, over the row of photographs: dots under it below 640 px, a row of
 * thumbnails under it to 1,023 px, a column of them at its left from 1,024 px, and the place said
 * once the row comes to rest. The browser still scrolls and snaps the row under a swipe or the
 * arrow keys, with or without this script. The photographs come drawn from the server, so the
 * island holds no image code, and its classes are joined as written (ADR 0068).
 */
export function GalleryTrack({
  slides,
  thumbnails,
}: {
  slides: readonly ReactNode[]
  thumbnails: readonly ReactNode[]
}) {
  const count = slides.length
  const { track, show, row } = useSlideTrack(count)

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
            {slide}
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
      {thumbnailButtons("mt-3 hidden flex-wrap gap-3 sm:flex lg:hidden")}
      <p role="status" className="sr-only">
        {track.rested === null ? "" : photoName(track.rested, count)}
      </p>
    </div>
  )
}
