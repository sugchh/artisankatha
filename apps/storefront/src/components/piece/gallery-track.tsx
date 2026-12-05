"use client"

import { useEffect, useReducer, useRef, type ReactNode } from "react"

import { nearestSlide, nextTrack, OPENED } from "@/lib/slide-track"

// Safari before 26.2 sends no scrollend. A pause this long in the row's scroll events stands in.
const REST_WAIT = 100

/** A dot's mark, its button's only one: a kajal pill for the photograph shown, else a sutli dot. */
const dot = (shown: boolean) =>
  shown
    ? "h-1.5 w-5 rounded-pill bg-kajal"
    : "size-1.5 rounded-pill bg-sutli transition-colors group-hover:bg-dust"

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
  const row = useRef<HTMLElement>(null)
  const frame = useRef(0)
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [track, dispatch] = useReducer(nextTrack, OPENED)
  const count = slides.length
  const name = (index: number) => `Photo ${index + 1} of ${count}`

  const nearest = () => {
    const node = row.current
    return node ? nearestSlide(node.scrollLeft, node.clientWidth, count) : 0
  }
  const rest = () => dispatch({ type: "rest", nearest: nearest() })
  const handBack = () => dispatch({ type: "handBack" })

  // A shopper may swipe before the script runs. The record starts where the row stands.
  useEffect(() => {
    const node = row.current
    if (!node) return
    dispatch({ type: "scroll", nearest: nearestSlide(node.scrollLeft, node.clientWidth, count) })
  }, [count])

  /** Scrolls the row to a photograph: smoothly, or at once under reduced motion. */
  const show = (slide: number) => {
    const node = row.current
    if (!node) return
    dispatch({ type: "press", slide })
    const left = slide * node.clientWidth
    const there = Math.abs(node.scrollLeft - left) < 1
    // Any scroll stops one still on its way, so a press always wins. A scroll that moves nothing
    // sends no scrollend, so the press comes to rest at once.
    node.scrollTo(there ? { left, behavior: "instant" } : { left })
    if (there) rest()
  }

  const onScroll = () => {
    if (!("onscrollend" in window)) {
      clearTimeout(wait.current)
      wait.current = setTimeout(rest, REST_WAIT)
    }
    // One look a frame, and none while a press scrolls the row: it marked its photograph already.
    if (track.target !== null || frame.current !== 0) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      dispatch({ type: "scroll", nearest: nearest() })
    })
  }

  /** The thumbnails, a button each, the one shown inside a 2 px kajal ring. */
  const thumbnailButtons = (place: string) => (
    <div className={`${place} noscript:hidden`}>
      {thumbnails.map((thumbnail, index) => (
        <button
          key={index}
          type="button"
          aria-label={name(index)}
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
        ref={row}
        aria-roledescription="carousel"
        aria-label="Photos"
        // The row takes the focus, so the arrow keys can scroll it.
        tabIndex={0}
        onScroll={onScroll}
        onScrollEnd={rest}
        onPointerDown={handBack}
        onWheel={handBack}
        onKeyDown={handBack}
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
      <div className="mt-3 flex justify-center sm:hidden noscript:hidden">
        {slides.map((_, index) => (
          <button
            key={index}
            type="button"
            aria-label={name(index)}
            aria-current={index === track.shown ? "true" : undefined}
            onClick={() => show(index)}
            className="group flex size-6 touch-manipulation items-center justify-center rounded-pill"
          >
            <span aria-hidden="true" className={dot(index === track.shown)} />
          </button>
        ))}
      </div>
      {thumbnailButtons("mt-3 hidden flex-wrap gap-3 sm:flex lg:hidden")}
      <p role="status" className="sr-only">
        {track.rested === null ? "" : name(track.rested)}
      </p>
    </div>
  )
}
