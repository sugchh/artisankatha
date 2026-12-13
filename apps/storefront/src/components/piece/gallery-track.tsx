"use client"

import type { ReactNode } from "react"

import { DotPager } from "@/components/piece/dot-pager"
import { GalleryCaption } from "@/components/piece/gallery-caption"
import { useLightbox } from "@/components/piece/use-lightbox"
import type { GalleryPhoto } from "@/lib/product"
import { photoName } from "@/lib/slide-track"
import { useSlideTrack } from "@/lib/use-slide-track"

/**
 * The gallery's island, over the row of photographs: dots under it below 640 px, a row of
 * thumbnails under it to 1,023 px, a column of them at its left from 1,024 px, and the place said
 * once the row comes to rest. The browser still scrolls and snaps the row under a swipe or the
 * arrow keys, with or without this script. The photographs come drawn from the server, so the
 * island holds no image code, and its classes are joined as written (ADR 0068). It is a figure, as
 * in the old store: under the row, the caption of the photograph shown and View larger share a
 * row, the caption holding the status, and the thumbnails' row comes under them. From 1,024 px the
 * thumbnails' column stands beside the figure, at its left, so the caption row wraps there as it
 * does below 1,024 px (ADR 0114). View larger and each photograph open the lightbox on the photograph shown.
 */
export function GalleryTrack({
  photos,
  title,
  slides,
  thumbnails,
}: {
  /** Each photograph's words: its address and alt text for the lightbox, its role and its caption. */
  photos: readonly GalleryPhoto[]
  title: string
  slides: readonly ReactNode[]
  thumbnails: readonly ReactNode[]
}) {
  const count = slides.length
  const { track, show, row } = useSlideTrack(count)
  const { viewLarger, photo, lightbox } = useLightbox(photos, title)

  /** The thumbnails, a button each, the one shown inside a 2 px kajal ring. */
  const thumbnailButtons = (place: string) => (
    <div className={`${place} noscript:hidden`}>
      {thumbnails.map((thumbnail, index) => (
        <button
          key={index}
          type="button"
          aria-label={`${photos[index]?.label ?? ""} ${photoName(index, count)}`.trim()}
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
    <>
      <div className="lg:flex lg:items-start lg:gap-3">
        {/* From 1,024 px the column stands before the row, in the tab order as on screen. */}
        {thumbnailButtons("hidden lg:flex lg:flex-col lg:gap-3")}
        <figure className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4">
          <section
            {...row}
            aria-roledescription="carousel"
            aria-label="Photos"
            // The row takes the focus, so the arrow keys can scroll it.
            tabIndex={0}
            // The dots and thumbnails mark the place, so the scrollbar hides, unless the script is off.
            className="flex w-full touch-manipulation snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-md [scrollbar-width:none] motion-safe:scroll-smooth noscript:[scrollbar-width:auto]"
          >
            {slides.map((slide, index) => (
              <div
                key={index}
                role="group"
                aria-roledescription="slide"
                aria-label={`${index + 1} of ${count}`}
                className="w-full shrink-0 snap-center"
              >
                {/* A pointer's way in: "View larger" is the keyboard's. */}
                <button {...photo(index)}>{slide}</button>
              </div>
            ))}
          </section>
          <DotPager
            count={count}
            shown={track.shown}
            show={show}
            tone="cotton"
            className="mt-3 w-full sm:hidden noscript:hidden"
          />
          {viewLarger(track.shown)}
          {thumbnailButtons("order-3 mt-3 hidden w-full flex-wrap gap-3 sm:flex lg:hidden")}
          <GalleryCaption photos={photos} shown={track.shown}>
            <span role="status" className="sr-only">
              {track.rested === null ? "" : photoName(track.rested, count)}
            </span>
          </GalleryCaption>
        </figure>
      </div>
      {lightbox}
    </>
  )
}
