import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react"
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  type SyntheticEvent,
} from "react"

import { DotPager } from "@/components/piece/dot-pager"
import { CaptionCell } from "@/components/piece/gallery-caption"
import { Photograph } from "@/components/piece/photograph"
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { lightboxClose, lightboxStep, lightboxZoom } from "@/components/ui/button-variants"
import type { GalleryPhoto } from "@/lib/product"
import { photoName } from "@/lib/slide-track"
import { useSlideTrack } from "@/lib/use-slide-track"
import { anchoredScroll, clampZoom, doubleTapZoom, stepZoom } from "@/lib/zoom"

// The lightbox's photograph fits a square of up to 620 px, the screen's width less 24 px on a phone.
const SIZES = "(min-width: 48rem) 620px, calc(100vw - 1.5rem)"
// Zoomed, it is drawn that many times as wide, so the browser picks a wider file from the same
// srcset. By whole levels, so a pinch asks for a file at 2, 3 and 4 times, not at every move.
const zoomedSizes = (level: number) => {
  const whole = Math.ceil(level)
  return `(min-width: 48rem) ${620 * whole}px, calc((100vw - 1.5rem) * ${whole})`
}

/** A point on the screen, as a pointer or a touch gives it. */
type Point = { clientX: number; clientY: number }

/** How far apart two fingers are. */
const spread = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

/**
 * The gallery's lightbox: a piece's photographs over kajal at 92 percent, one at a time, whole and
 * in their own shape, at the screen's middle (ADR 0071). Above them the piece's name, the
 * photograph's place and Close, which takes the focus. Below 768 px the dots sit under the square,
 * and from 768 px Previous and Next stand beside it. Under them, the photograph's caption, as the
 * gallery writes it, and each photograph's own alt text (ADR 0114). A swipe, the arrow keys, a dot
 * or an arrow moves to another photograph. A piece with one photograph has no place, no dots and no
 * arrows (ADR 0070). A pinch, a double tap, or Zoom in and Zoom out from 768 px, zooms the
 * photograph shown up to four times, and its square scrolls to pan it (ADR 0072). Escape or Close
 * closes it, and the focus goes back to the control that opened it. The gallery's island fetches
 * this module, Base UI with it, when a shopper first reaches for "View larger" or a photograph (ADR
 * 0069), so it runs in the browser without a directive of its own.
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
        overlayClassName="bg-kajal/92 duration-280"
        className="top-0 left-0 h-svh w-full max-w-none translate-x-0 translate-y-0 border-0 bg-transparent text-cotton duration-280"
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
  // How far the photograph shown is zoomed. Another photograph shown starts whole: React's docs set
  // state while drawing for a value that follows one from the draw before.
  const [zoom, setZoom] = useState({ slide: start, level: 1 })
  if (zoom.slide !== track.shown) setZoom({ slide: track.shown, level: 1 })
  const level = zoom.level
  // The point a zoom holds still, kept until the photograph is drawn at its new size.
  const anchor = useRef<{ x: number; y: number; left: number; top: number; from: number }>(null)
  // A photograph taller than wide fills its square's height, the others its width. Medusa stores
  // no photograph's shape, so the lightbox reads it from each file once it has loaded (ADR 0071).
  const [tall, setTall] = useState<ReadonlySet<string>>(() => new Set())
  const measure = (src: string) => (event: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = event.currentTarget
    if (naturalHeight > naturalWidth) setTall((known) => new Set(known).add(src))
  }

  // A step taken from the photograph keeps the focus on the photograph shown.
  useLayoutEffect(() => {
    const node = row.ref.current
    const slide = node?.children[track.shown]
    if (slide instanceof HTMLElement && node?.contains(document.activeElement)) {
      slide.focus({ preventScroll: true })
    }
  }, [track.shown, row.ref])

  // The zoomed photograph keeps the point under the fingers, the pointer or the middle where it was.
  useLayoutEffect(() => {
    const slide = row.ref.current?.children[track.shown]
    const from = anchor.current
    anchor.current = null
    if (!slide || !from) return
    slide.scrollTo({
      left: anchoredScroll(from.left, from.x, from.from, level),
      top: anchoredScroll(from.top, from.y, from.from, level),
      behavior: "instant",
    })
  })

  const go = (slide: number) => {
    if (slide >= 0 && slide < count && slide !== track.shown) show(slide)
  }

  const zoomTo = (next: number, at?: Point) => {
    const slide = row.ref.current?.children[track.shown]
    const photo = slide?.querySelector("img")
    const to = clampZoom(next)
    if (!slide || !photo || to === level) return
    const frame = slide.getBoundingClientRect()
    const box = photo.getBoundingClientRect()
    anchor.current = {
      x: at ? at.clientX - frame.left : frame.width / 2,
      y: at ? at.clientY - frame.top : frame.height / 2,
      // How far the photograph's edge lies before its square's: its scroll once it overflows, and
      // less than nothing while it is smaller and centred. anchoredScroll takes it as the scroll.
      left: frame.left - box.left,
      top: frame.top - box.top,
      from: level,
    }
    setZoom({ slide: track.shown, level: to })
  }

  // A double tap, or a double click, zooms about the point under it.
  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => zoomTo(doubleTapZoom(level), event)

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
    // Zoomed, the arrow keys pan the photograph: its square scrolls by itself.
    if (level > 1 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (by === 0) return
    event.preventDefault()
    go(track.shown + by)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <div className="flex min-h-15 items-center justify-between gap-4 px-5 py-2 md:min-h-22 md:px-10">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4">
          <DialogTitle className="text-h3 text-cotton">{title}</DialogTitle>
          {steps ? (
            <p role="status" className="text-small font-medium text-jute">
              <span className="sr-only">Photo </span>
              {`${track.shown + 1} of ${count}`}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* A phone pinches and double taps: the buttons show from 768 px. */}
          <button
            type="button"
            aria-label="Zoom out"
            aria-disabled={stepZoom(level, -1) === level || undefined}
            onClick={() => zoomTo(stepZoom(level, -1))}
            className={`${lightboxZoom} hidden md:inline-flex`}
          >
            <ZoomOutIcon size={20} focusable="false" />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            aria-disabled={stepZoom(level, 1) === level || undefined}
            onClick={() => zoomTo(stepZoom(level, 1))}
            className={`${lightboxZoom} hidden md:inline-flex`}
          >
            <ZoomInIcon size={20} focusable="false" />
          </button>
          <DialogClose ref={close} aria-label="Close" className={lightboxClose}>
            <span className="hidden md:inline">Close</span>
            <XIcon size={20} focusable="false" />
          </DialogClose>
        </div>
      </div>

      {/* Under the square, its dots on a phone, then the caption's block. From 768 px the caption's
          block and 28 px more keep the top row's 88 px clear under the square, so it sits at the
          middle. */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-3 [container-type:size] md:px-26 md:pb-7">
        {/* On a phone the square leaves the dots their 12 px margin and their 24 px buttons. */}
        <div className="relative size-[min(38.75rem,100cqw,calc(100cqh_-_2.25rem))] md:size-[min(38.75rem,100cqw,100cqh)]">
          {steps ? (
            <button
              type="button"
              aria-label="Previous photo"
              aria-disabled={track.shown === 0 || undefined}
              onClick={() => go(track.shown - 1)}
              className={`${lightboxStep} absolute top-1/2 right-full mr-8 hidden -translate-y-1/2 md:flex`}
            >
              <ChevronLeftIcon size={24} focusable="false" />
            </button>
          ) : null}
          <div
            {...row}
            // Zoomed, the row holds still, so a swipe pans the photograph.
            className={`flex size-full touch-manipulation snap-x snap-mandatory overflow-y-hidden overscroll-x-contain [scrollbar-width:none] motion-safe:scroll-smooth ${level > 1 ? "overflow-x-hidden" : "overflow-x-auto"}`}
          >
            {photos.map(({ url: src, alt }, index) => {
              const shown = index === track.shown
              const zoomed = shown && level > 1
              return (
                // The photograph shown is a region the focus can reach, named by its place. The
                // others are hidden from a screen reader until they are shown. A finger pans, and a
                // pinch is the lightbox's: the browser never zooms the page under a photograph.
                // Zoomed, the square scrolls, with `safe` centring so no side is out of reach.
                <div
                  key={src}
                  role={shown ? "region" : undefined}
                  aria-label={
                    shown ? `${photoName(index, count)}${zoomed ? ", zoomed" : ""}` : undefined
                  }
                  aria-hidden={shown ? undefined : true}
                  tabIndex={shown ? 0 : -1}
                  onDoubleClick={shown ? onDoubleClick : undefined}
                  className={`focus-inset flex size-full shrink-0 snap-center items-center-safe justify-center-safe touch-pan-x touch-pan-y ${zoomed ? "cursor-zoom-out overflow-auto overscroll-contain rounded-tile" : "cursor-zoom-in"}`}
                >
                  <Photograph
                    src={src}
                    alt={alt}
                    width={620}
                    sizes={zoomed ? zoomedSizes(level) : SIZES}
                    // The photograph shown and its two neighbours load at once, the rest on the way.
                    fetch={Math.abs(index - track.shown) <= 1 ? "eager" : "lazy"}
                    look={tall.has(src) ? "lightboxTall" : "lightbox"}
                    zoom={shown ? level : 1}
                    onLoad={measure(src)}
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
              className={`${lightboxStep} absolute top-1/2 left-full ml-8 hidden -translate-y-1/2 md:flex`}
            >
              <ChevronRightIcon size={24} focusable="false" />
            </button>
          ) : null}
        </div>
        {steps ? (
          <DotPager
            count={count}
            shown={track.shown}
            show={go}
            tone="kajal"
            className="mt-3 md:hidden"
          />
        ) : null}
      </div>
      {/* The photograph's caption, centred under it in Small jute, as the gallery's names it. */}
      <p className="mx-auto max-w-measure px-5 pt-4 pb-6 text-center text-small text-jute">
        <CaptionCell photos={photos} shown={track.shown} />
      </p>
    </div>
  )
}
