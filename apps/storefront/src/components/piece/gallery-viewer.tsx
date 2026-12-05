import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react"
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
  type SyntheticEvent,
} from "react"

import { DotPager } from "@/components/piece/dot-pager"
import { Photograph } from "@/components/piece/photograph"
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { lightboxClose, lightboxStep } from "@/components/ui/button-variants"
import { photoName } from "@/lib/slide-track"
import { useSlideTrack } from "@/lib/use-slide-track"

// The lightbox's photograph fits a square of up to 620 px, the screen's width less 24 px on a phone.
const SIZES = "(min-width: 48rem) 620px, calc(100vw - 1.5rem)"

/**
 * The gallery's lightbox: a piece's photographs over kajal at 92 percent, one at a time, whole and
 * in their own shape, at the screen's middle (ADR 0071). Above them the piece's name, the
 * photograph's place and Close, which takes the focus. Below 768 px the dots sit under the square, and from 768 px Previous and Next stand beside
 * it. A swipe, the arrow keys, a dot or an arrow moves to another photograph. A piece with one
 * photograph has no place, no dots and no arrows (ADR 0070). Escape or Close closes
 * it, and the focus goes back to the control that opened it. The gallery's island fetches this
 * module, Base UI with it, when a shopper first reaches for "View larger" or a photograph
 * (ADR 0069), so it runs in the browser without a directive of its own.
 */
export function GalleryViewer({
  photos,
  title,
  start,
  open,
  onOpenChange,
  opener,
}: {
  photos: readonly string[]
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
  photos: readonly string[]
  title: string
  start: number
  close: RefObject<HTMLButtonElement | null>
}) {
  const count = photos.length
  // One photograph has nothing to step to.
  const steps = count > 1
  const { track, show, row } = useSlideTrack<HTMLDivElement>(count, start)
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

  const go = (slide: number) => {
    if (slide >= 0 && slide < count && slide !== track.shown) show(slide)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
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
        <DialogClose ref={close} aria-label="Close" className={lightboxClose}>
          <span className="hidden md:inline">Close</span>
          <XIcon size={20} focusable="false" />
        </DialogClose>
      </div>

      {/* On a phone 24 px stays clear under the dots, so they never sit on the screen's edge. From
          768 px the top row's 88 px stays clear under the square too, so it sits at the middle. */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-3 pb-6 [container-type:size] md:px-26 md:pb-22">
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
            className="flex size-full touch-manipulation snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] motion-safe:scroll-smooth"
          >
            {photos.map((src, index) => {
              const shown = index === track.shown
              return (
                // The photograph shown is a region the focus can reach, named by its place. The
                // others are hidden from a screen reader until they are shown.
                <div
                  key={src}
                  role={shown ? "region" : undefined}
                  aria-label={shown ? photoName(index, count) : undefined}
                  aria-hidden={shown ? undefined : true}
                  tabIndex={shown ? 0 : -1}
                  className="focus-inset flex size-full shrink-0 snap-center items-center justify-center"
                >
                  <Photograph
                    src={src}
                    alt={title}
                    width={620}
                    sizes={SIZES}
                    // The photograph shown and its two neighbours load at once, the rest on the way.
                    fetch={Math.abs(index - track.shown) <= 1 ? "eager" : "lazy"}
                    look={tall.has(src) ? "lightboxTall" : "lightbox"}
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
    </div>
  )
}
