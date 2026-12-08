import { CircleAlertIcon, TrashIcon, XIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type SubmitEvent } from "react"

import { FailureWords } from "@/components/feedback/action-failure"
import { buttonVariants, onKajalLink } from "@/components/ui/button-variants"
import { Spinner } from "@/components/ui/spinner"
import type { GuardFailure } from "@/lib/action-state"
import type { RemovedView } from "@/lib/bag"

/** The bag's one toast: a removal with its Undo, or a failure. */
export type Toast =
  | Readonly<{
      kind: "removed"
      removed: RemovedView
      /** Undo's press that got no answer, which the toast says while it keeps Undo, or null. */
      unanswered: GuardFailure | null
    }>
  | Readonly<{
      kind: "failure"
      code: string
      message: string
      /** The line it was pressed on, still on the page or gone, or null for Undo's. */
      line: string | null
    }>

/** The toast on show, the answer it is read from, which is its identity, and whether it fades. */
export type ShownToast = Readonly<{ toast: Toast; key: object; fading: boolean }>

/** Undo's form: the add action's dispatcher, whether it runs, and what its press checks first. */
export type UndoForm = Readonly<{
  action: (payload: FormData) => void
  pending: boolean
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
}>

/** How long a toast without Undo stays, and its fade out, SLIP's `duration-200` (DESIGN.md, Toast). */
const TOAST_MS = 6000
export const FADE_MS = 200

// Its place: on a phone 20 px from each side and 16 px above the buy bar; from 768 px on the page's
// margin, 32 px from the bottom, as wide as its words up to the drawer's width, and never past the
// margin on the right either, which enlarged text on a tablet would otherwise reach.
const PLACE =
  "fixed inset-x-5 bottom-[calc(var(--buy-bar-height)+1rem)] z-40 md:inset-x-8 md:bottom-8 md:w-fit lg:inset-x-10 xl:inset-x-[max(4rem,calc((100%-var(--container-page))/2))]"
// The kajal slip: it rises 8 px and fades in, and fades out where it stands. One row of two parts,
// the icon with the words, then Undo and Close at the row's end. When the words can't keep 6rem
// beside the buttons, as with enlarged text on a phone, the buttons go under them, still at the end.
// A word longer than its line, as a piece's name at 200 % on a phone, breaks inside the slip.
const SLIP = `${PLACE} flex min-h-14 max-w-drawer flex-wrap items-center gap-3 rounded-thumb bg-kajal py-2 pr-2 pl-4 font-medium text-cotton wrap-anywhere animate-toast-in transition-opacity duration-200 data-leaving:opacity-0 data-leaving:ease-in [&_svg]:size-5 [&_svg]:shrink-0`
// The words' basis: the icon's 1.25rem, the gap's 0.75rem and the words' 6rem.
const LEAD = "flex min-w-0 grow basis-32 items-center gap-3"
const ACTIONS = "ml-auto flex items-center gap-3"
const CLOSE = buttonVariants({ variant: "onKajal", size: "icon" })

/**
 * The toast's frame, in the page whether a toast shows or not: hidden and empty without one, so its
 * polite region is there before its words arrive. A screen reader hears the focused Undo or Close,
 * then the words, once each. A toast without Undo fades after six seconds, held while it is under
 * the pointer or holds the focus. While it shows, fading included, the root's `--toast-height` is
 * its slip's height and the gap under it, which the page keeps free at its foot (theme.css).
 */
export function BagToast({
  shown,
  onClose,
  undo,
}: {
  shown: ShownToast | null
  /** Fades the toast read from this answer out, then ends it. */
  onClose: (key: object) => void
  undo: UndoForm
}) {
  const box = useRef<HTMLDivElement>(null)
  const toast = shown?.toast ?? null
  // The toast's identity and its fade: the timer starts again only when one of them changes.
  const key = shown?.key ?? null
  const fading = shown?.fading ?? false
  // The toast the pointer or the focus is in. A hold belongs to its toast, so a new toast starts
  // free: React calls no onBlur for a focused button it takes away itself, as Undo put back is.
  const [heldKey, setHeldKey] = useState<object | null>(null)
  const held = key !== null && heldKey === key
  const payload = toast?.kind === "removed" ? toast.removed.undo : null
  // A failure's words, an unanswered Undo's among them, or null for a removal's.
  const failure = toast?.kind === "failure" ? toast : (toast?.unanswered ?? null)

  // The room, written on the root before the slip is painted and again whenever the slip resizes:
  // its height, and its gap to the buy bar or to the screen's foot, read from its place. The
  // cleanup takes the room away, as it does on a page Next keeps hidden.
  const showing = shown !== null
  useLayoutEffect(() => {
    const slip = box.current
    if (!showing || !slip) return
    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(slip)
      const bar = parseFloat(style.getPropertyValue("--buy-bar-height")) || 0
      const gap = parseFloat(style.bottom) - bar
      root.style.setProperty("--toast-height", `${slip.getBoundingClientRect().height + gap}px`)
    })
    observer.observe(slip)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--toast-height")
    }
  }, [showing])

  useEffect(() => {
    if (key === null || payload !== null || held || fading) return
    const timer = setTimeout(() => onClose(key), TOAST_MS)
    return () => clearTimeout(timer)
  }, [key, payload, held, fading, onClose])

  return (
    <div
      ref={box}
      data-toast={shown ? "" : undefined}
      data-leaving={fading || undefined}
      onPointerEnter={() => setHeldKey(key)}
      onPointerLeave={() => setHeldKey(null)}
      onFocus={() => setHeldKey(key)}
      onBlur={(event) => {
        // A switch to another tab or app takes the focus from the page too: the toast still holds
        // it, and gets it back on return.
        if (document.hasFocus() && !event.currentTarget.contains(event.relatedTarget)) {
          setHeldKey(null)
        }
      }}
      className={shown ? SLIP : "sr-only"}
    >
      <div className={LEAD}>
        {shown === null ? null : failure ? (
          <CircleAlertIcon className="text-rani-soft" aria-hidden="true" focusable="false" />
        ) : (
          <TrashIcon aria-hidden="true" focusable="false" />
        )}
        <p role="status" className="min-w-0 flex-1">
          {failure ? (
            <FailureWords failure={failure} />
          ) : toast?.kind === "removed" ? (
            toast.removed.message
          ) : null}
        </p>
      </div>
      {shown ? (
        <div className={ACTIONS}>
          {payload ? (
            // Undo posts the line's piece, variant and quantity to the add action the buy row uses.
            <form action={undo.action} onSubmit={undo.onSubmit} className="contents">
              <input type="hidden" name="handle" value={payload.handle} />
              <input type="hidden" name="variant" value={payload.variant} />
              <input type="hidden" name="quantity" value={payload.quantity} />
              <button
                type="submit"
                aria-disabled={undo.pending || undefined}
                className={onKajalLink}
              >
                {/* While it runs, it says so with the spinner (DESIGN.md, Loading). */}
                {undo.pending ? <Spinner /> : null}
                {undo.pending ? "Undoing" : "Undo"}
              </button>
            </form>
          ) : null}
          <button
            type="button"
            aria-label="Close message"
            onClick={() => onClose(shown.key)}
            className={CLOSE}
          >
            <XIcon aria-hidden="true" focusable="false" />
          </button>
        </div>
      ) : null}
    </div>
  )
}
