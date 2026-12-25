import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react"
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react"

import { DotPager } from "@/components/piece/dot-pager"
import { CaptionCell } from "@/components/piece/gallery-caption"
import { Photograph, type PhotoSize } from "@/components/piece/photograph"
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { lightboxClose, lightboxStep, lightboxZoom } from "@/components/ui/button-variants"
import type { GalleryPhoto } from "@/lib/product"
import { photoName } from "@/lib/slide-track"
import { useSlideTrack } from "@/lib/use-slide-track"
import { anchoredScroll, clampZoom, doubleTapZoom, stepZoom, wholeInside } from "@/lib/zoom"

// How wide a photograph is drawn, at the most: the screen's width, or, where the controls stand
// beside it, the screen less their two sides of 9.5rem, and no wider than a 4:3 photograph as tall
// as the screen. The query is theme.css's `beside`.
const SIZES =
  "(min-width: 35rem) and (min-height: 20rem) and (min-aspect-ratio: 6/5) min(100vw - 19rem, 133vh), 100vw"

// A mouse that moves this far while pressed drags the photograph, and its release is no click.
const DRAG = 5

/** A point on the screen, as a pointer or a touch gives it. */
type Point = { clientX: number; clientY: number }

/** How far one photograph is zoomed: its level, and past whole size the size that makes it. */
type Zoom = Readonly<{ slide: number; level: number; size?: PhotoSize }>

/** How far apart two fingers are. */
const spread = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

/**
 * The gallery's lightbox: a piece's photographs over the whole screen, on kajal, one at a time,
 * whole and as large as the screen holds them (ADR 0182). On a screen wider than tall the
 * photograph takes the screen's height, and the controls stand in the empty sides: the photograph's
 * place and Previous at the left, over its caption, and Close, which takes the focus, Next and the
 * zoom at the right. On any other it takes the screen's width, under its place, the zoom from 768 px
 * and Close, and over its dots and its caption. The caption is the one the gallery writes, and each
 * photograph is described by its own alt text (ADR 0114). A swipe, the arrow keys, a dot or an arrow
 * moves to another photograph. A piece with one photograph has no place, no dots and no arrows (ADR
 * 0070). A click, a double tap, a pinch, or Zoom in and Zoom out, zooms the photograph shown up to
 * four times: it fills the screen then, under the controls, and the screen scrolls or drags to pan
 * it (ADRs 0072 and 0182). Escape or Close closes it, and the focus goes back to the control that
 * opened it. The gallery's island fetches this module, Base UI with it, when a shopper first reaches
 * for "View larger" or a photograph (ADR 0069), so it runs in the browser without a directive of its
 * own.
 */
export function GalleryViewer({
  photos,
  title,
  start,
  open,
  onOpenChange,
  opener,
}: {
  /** Each photograph's address, alt text and caption. */
  photos: readonly GalleryPhoto[]
  title: string
  /** The photograph the gallery showed when the lightbox opened. */
  start: number
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The control that opened the lightbox, which takes the focus back when it closes. */
  opener: RefObject<HTMLElement | null>
}) {
  const close = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        initialFocus={close}
        finalFocus={opener}
        overlayClassName="bg-kajal duration-280"
        // As tall as the screen is now, so nothing of the page shows under it while a phone's address
        // bar is away.
        className="top-0 left-0 h-dvh w-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 bg-transparent text-cotton duration-280"
      >
        <Lightbox photos={photos} title={title} start={start} close={close} />
      </DialogContent>
    </Dialog>
  )
}

// Drawn with each opening, so the lightbox starts again on the gallery's photograph.
function Lightbox({
  photos,
  title,
  start,
  close,
}: {
  photos: readonly GalleryPhoto[]
  title: string
  start: number
  close: RefObject<HTMLButtonElement | null>
}) {
  const count = photos.length
  // One photograph has nothing to step to.
  const steps = count > 1
  const { track, show, row } = useSlideTrack<HTMLDivElement>(count, start)
  // How far the photograph shown is zoomed, and the size that makes it. Another photograph shown
  // starts whole: React's docs set state while drawing for a value that follows one from the draw
  // before.
  const [zoom, setZoom] = useState<Zoom>({ slide: start, level: 1 })
  if (zoom.slide !== track.shown) setZoom({ slide: track.shown, level: 1 })
  const { level, size } = zoom
  const zoomed = level > 1
  // The point a zoom holds still, and where the photograph's edges were, kept until the photograph
  // is drawn at its new size.
  const anchor = useRef<{ x: number; y: number; left: number; top: number; level: number }>(null)

  // A step taken from the photograph keeps the focus on the photograph shown.
  useLayoutEffect(() => {
    const node = row.ref.current
    const slide = node?.children[track.shown]
    if (slide instanceof HTMLElement && node?.contains(document.activeElement)) {
      slide.focus({ preventScroll: true })
    }
  }, [track.shown, row.ref])

  // The zoomed photograph keeps the point under the fingers, the pointer or the middle where it was.
  // Its slide takes the whole screen by now, so how far the photograph's old edge lay before the
  // slide's is measured from where the slide is.
  useLayoutEffect(() => {
    const slide = row.ref.current?.children[track.shown]
    const from = anchor.current
    anchor.current = null
    if (!slide || !from) return
    const frame = slide.getBoundingClientRect()
    slide.scrollTo({
      left: anchoredScroll(frame.left - from.left, from.x - frame.left, from.level, level),
      top: anchoredScroll(frame.top - from.top, from.y - frame.top, from.level, level),
      behavior: "instant",
    })
  })

  const go = (slide: number) => {
    if (slide >= 0 && slide < count && slide !== track.shown) show(slide)
  }

  const zoomTo = (next: number, at?: Point) => {
    const slide = row.ref.current?.children[track.shown]
    const img = slide?.querySelector("img")
    const to = clampZoom(next)
    if (!slide || !img || to === level) return
    const frame = slide.getBoundingClientRect()
    const box = img.getBoundingClientRect()
    // Whole, the photograph stands in its own shape inside its img's box, and one that hasn't loaded
    // has none to zoom. Zoomed, it fills the box: its file can't be asked then, since the browser
    // gives it no size while the wider one is on its way.
    if (!zoomed && !img.naturalWidth) return
    const photo = zoomed ? box : wholeInside(box, img.naturalWidth / img.naturalHeight)
    anchor.current = {
      x: at?.clientX ?? frame.left + frame.width / 2,
      y: at?.clientY ?? frame.top + frame.height / 2,
      left: photo.left,
      top: photo.top,
      level,
    }
    const by = to / level
    setZoom({
      slide: track.shown,
      level: to,
      size: to > 1 ? { width: photo.width * by, height: photo.height * by } : undefined,
    })
  }

  // A mouse zooms by a click, and pans a zoomed photograph by a drag. A finger's tap zooms nothing,
  // since a swipe may begin with one: it double taps, and pans by the browser's own scrolling.
  const press = useRef({ mouse: false, x: 0, y: 0, left: 0, top: 0, dragged: false })
  const pointer = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      const slide = event.currentTarget
      const mouse = event.pointerType === "mouse"
      const { scrollLeft: left, scrollTop: top } = slide
      press.current = { mouse, x: event.clientX, y: event.clientY, left, top, dragged: false }
      if (mouse && zoomed) slide.setPointerCapture(event.pointerId)
    },
    // Measured from the press, so no move's rounding adds to the next one's.
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const from = press.current
      if (!from.mouse || event.buttons !== 1) return
      const [x, y] = [event.clientX - from.x, event.clientY - from.y]
      from.dragged ||= Math.hypot(x, y) >= DRAG
      if (!from.dragged || !zoomed) return
      event.currentTarget.scrollTo({
        left: from.left - x,
        top: from.top - y,
        behavior: "instant",
      })
    },
    onClick: (event: MouseEvent<HTMLDivElement>) => {
      const { mouse, dragged } = press.current
      if (mouse && !dragged) zoomTo(doubleTapZoom(level), event)
    },
    onDoubleClick: (event: MouseEvent<HTMLDivElement>) => {
      if (!press.current.mouse) zoomTo(doubleTapZoom(level), event)
    },
    // The browser would lift the img itself, as a file to drop elsewhere.
    onDragStart: (event: DragEvent) => event.preventDefault(),
  }

  // A pinch zooms about the point between the two fingers, by how much further apart they are than
  // when it began. One finger still swipes the row, or pans a zoomed photograph.
  const pinch = useRef<{ spread: number; level: number }>(null)
  const onTouch = useEffectEvent((event: TouchEvent) => {
    const [a, b] = [event.touches[0], event.touches[1]]
    // Two fingers on one point have no spread to compare a move with.
    const apart = a && b && event.touches.length === 2 ? spread(a, b) : 0
    if (!a || !b || apart === 0) {
      pinch.current = null
    } else if (event.type !== "touchmove" || !pinch.current) {
      pinch.current = { spread: apart, level }
    } else {
      // The browser would zoom the page itself: this is why the move can't be a passive listener.
      if (event.cancelable) event.preventDefault()
      zoomTo((pinch.current.level * apart) / pinch.current.spread, {
        clientX: (a.clientX + b.clientX) / 2,
        clientY: (a.clientY + b.clientY) / 2,
      })
    }
  })
  useEffect(() => {
    const node = row.ref.current
    if (!node) return
    const listening = new AbortController()
    const { signal } = listening
    for (const type of ["touchstart", "touchend", "touchcancel"] as const) {
      node.addEventListener(type, (event) => onTouch(event), { signal, passive: true })
    }
    node.addEventListener("touchmove", (event) => onTouch(event), { signal, passive: false })
    return () => listening.abort()
  }, [row.ref])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Zoomed, the arrow keys pan the photograph: its slide scrolls by itself.
    if (zoomed || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (by === 0) return
    event.preventDefault()
    go(track.shown + by)
  }

  return (
    // One grid at every shape of screen: over, the photograph, and under. On a wide one its two sides
    // take the controls, the arrows in the middle row, so a caption too tall for its row moves the
    // arrows and never runs under one. The photographs' row only ever moves in the grid: taken out of
    // it, a phone's turn would lose the row's place.
    <div
      className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] beside:grid-cols-[9.5rem_1fr_9.5rem] beside:grid-rows-[1fr_auto_1fr]"
      onKeyDown={onKeyDown}
    >
      <DialogTitle className="sr-only">{title}</DialogTitle>
      {/* Over the photograph, or, on a wide screen, each control in its own corner. The row lets a
          press between them through to a zoomed photograph under it. */}
      <div className="pointer-events-none z-10 col-start-1 row-start-1 flex min-h-15 items-center gap-4 px-4 *:pointer-events-auto beside:contents">
        {steps ? (
          <div className="rounded-pill bg-kajal px-3 py-1 beside:z-10 beside:col-start-1 beside:row-start-1 beside:mt-6 beside:ml-6 beside:self-start beside:justify-self-start">
            <p role="status" className="text-small font-medium text-jute">
              <span className="sr-only">Photo </span>
              {`${track.shown + 1} of ${count}`}
            </p>
          </div>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-2 beside:contents">
          {/* A phone held upright pinches and double taps: the buttons show from 768 px, and wherever
              the controls stand beside the photograph. */}
          <div className="flex gap-1 beside:z-10 beside:col-start-3 beside:row-start-3 beside:mr-5 beside:mb-5 beside:self-end beside:justify-self-end">
            <button
              type="button"
              aria-label="Zoom out"
              aria-disabled={stepZoom(level, -1) === level || undefined}
              onClick={() => zoomTo(stepZoom(level, -1))}
              className={`${lightboxZoom} hidden md:inline-flex beside:inline-flex`}
            >
              <ZoomOutIcon size={20} focusable="false" />
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              aria-disabled={stepZoom(level, 1) === level || undefined}
              onClick={() => zoomTo(stepZoom(level, 1))}
              className={`${lightboxZoom} hidden md:inline-flex beside:inline-flex`}
            >
              <ZoomInIcon size={20} focusable="false" />
            </button>
          </div>
          <DialogClose
            ref={close}
            aria-label="Close"
            className={`${lightboxClose} beside:z-10 beside:col-start-3 beside:row-start-1 beside:mt-5 beside:mr-5 beside:self-start beside:justify-self-end`}
          >
            <span className="hidden md:inline">Close</span>
            <XIcon size={20} focusable="false" />
          </DialogClose>
        </div>
      </div>

      {steps ? (
        <button
          type="button"
          aria-label="Previous photo"
          aria-disabled={track.shown === 0 || undefined}
          onClick={() => go(track.shown - 1)}
          className={`${lightboxStep} z-10 col-start-1 row-start-2 ml-8 hidden beside:flex`}
        >
          <ChevronLeftIcon size={24} focusable="false" />
        </button>
      ) : null}
      {/* The photographs' row is always as wide as the screen, so it stands on the same photograph
          when a zoom gives it the screen's height too. Zoomed, it holds still, so a swipe pans the
          photograph. */}
      <div
        {...row}
        className={`flex min-h-0 min-w-0 touch-manipulation snap-x snap-mandatory overflow-y-hidden overscroll-x-contain [scrollbar-width:none] motion-safe:scroll-smooth beside:col-span-full beside:row-span-full ${zoomed ? "col-span-full row-span-full overflow-x-hidden" : "col-start-1 row-start-2 overflow-x-auto"}`}
      >
        {photos.map(({ url: src, alt }, index) => {
          const shown = index === track.shown
          return (
            // The photograph shown is a region the focus can reach, named by its place. The others
            // are hidden from a screen reader until they are shown. A finger pans, and a pinch is the
            // lightbox's: the browser never zooms the page under a photograph. Whole, the photograph
            // keeps out of the controls' sides. Zoomed, its slide scrolls, with `safe` centring so no
            // side is out of reach.
            <div
              key={src}
              role={shown ? "region" : undefined}
              aria-label={
                shown ? `${photoName(index, count)}${zoomed ? ", zoomed" : ""}` : undefined
              }
              aria-hidden={shown ? undefined : true}
              tabIndex={shown ? 0 : -1}
              {...(shown ? pointer : undefined)}
              className={`focus-inset flex size-full shrink-0 touch-pan-x touch-pan-y snap-center items-center-safe justify-center-safe [scrollbar-width:none] select-none ${shown && zoomed ? "cursor-zoom-out overflow-auto overscroll-contain" : "cursor-zoom-in beside:px-38"}`}
            >
              <Photograph
                src={src}
                alt={alt}
                width={960}
                // Zoomed, the browser picks a wider file from the same srcset: by whole levels, so a
                // pinch asks for a file at 2, 3 and 4 times, not at every move.
                sizes={
                  shown && size ? `${Math.round((size.width / level) * Math.ceil(level))}px` : SIZES
                }
                // The photograph shown and its two neighbours load at once, the rest on the way.
                fetch={Math.abs(index - track.shown) <= 1 ? "eager" : "lazy"}
                look="lightbox"
                zoomed={shown ? size : undefined}
              />
            </div>
          )
        })}
      </div>
      {steps ? (
        <button
          type="button"
          aria-label="Next photo"
          aria-disabled={track.shown === count - 1 || undefined}
          onClick={() => go(track.shown + 1)}
          className={`${lightboxStep} z-10 col-start-3 row-start-2 mr-8 hidden justify-self-end beside:flex`}
        >
          <ChevronRightIcon size={24} focusable="false" />
        </button>
      ) : null}

      {/* The dots and the caption in Small jute, as the gallery's names the photograph: under it, or
          the caption alone at the foot of the left side. They wait while a zoomed photograph takes
          their place. */}
      <div
        className={`col-start-1 row-start-3 px-5 pt-3 pb-4 text-center beside:z-10 beside:mb-6 beside:ml-6 beside:w-30 beside:self-end beside:p-0 beside:pt-3 beside:text-left ${zoomed ? "invisible" : ""}`}
      >
        {steps ? (
          <DotPager
            count={count}
            shown={track.shown}
            show={go}
            tone="kajal"
            className="mb-1 beside:hidden"
          />
        ) : null}
        <p className="mx-auto max-w-measure text-small text-jute">
          <CaptionCell photos={photos} shown={track.shown} />
        </p>
      </div>
    </div>
  )
}
