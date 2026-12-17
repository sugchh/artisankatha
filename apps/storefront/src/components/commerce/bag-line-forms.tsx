"use client"

import { MinusIcon, PlusIcon, TrashIcon } from "lucide-react"
import {
  createContext,
  Fragment,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react"

import { BagToast, FADE_MS, type ShownToast, type Toast } from "@/components/commerce/bag-toast"
import { ActionFailure } from "@/components/feedback/action-failure"
import {
  buttonVariants,
  quietLink,
  stepButton,
  stepperFrame,
} from "@/components/ui/button-variants"
import { Spinner } from "@/components/ui/spinner"
import {
  failedPress,
  isConnectionFailure,
  useAnswerOfThisVisit,
  useGuardedActionState,
  type GuardFailure,
} from "@/lib/action-state"
import {
  addToBag,
  changeBagLine,
  updateBag,
  type AddToBagState,
  type BagLineState,
  type BagUpdateState,
} from "@/lib/actions/bag"
import type { LineFix, LineView } from "@/lib/bag"
import { phoneInset8 } from "@/lib/layout"

/** The press an action runs for: its line, and the quantity it asks for, nought for Remove. */
type Pressed = Readonly<{ line: string; quantity: number }>

type BagFormsValue = Readonly<{
  /** The last line answer, for the visit it was given on. */
  state: BagLineState
  formAction: (payload: FormData) => void
  running: Pressed | null
  /** Whether a line's press, Undo or Update my bag runs: every other press waits. */
  busy: boolean
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
  /** The variant the last Undo put back, whose line takes the focus, or null. */
  restored: string | null
  updateAction: (payload: FormData) => void
  updating: boolean
  onUpdate: (event: SubmitEvent<HTMLFormElement>) => void
  /** Why the last press of Update my bag failed, while it is the latest press. */
  updateFailure: Extract<BagUpdateState, { ok: false }> | null
}>

const BagFormsContext = createContext<BagFormsValue | null>(null)

function useBagForms(): BagFormsValue {
  const value = use(BagFormsContext)
  if (!value) throw new Error("A bag line's form renders inside BagForms.")
  return value
}

/** A press that got no answer, or a page left open across a deploy: the notice, at its line. */
const failedLine = (formData: FormData, failure: GuardFailure): BagLineState => ({
  ok: false,
  line: String(formData.get("line") ?? ""),
  ...failure,
})

/** An Undo's press: the removal it was for, and Undo's answer before it, which its own replaces. */
type UndoPress = Readonly<{ state: BagLineState; before: AddToBagState }>

/**
 * The toast two answers show: Undo's, which comes only for a removal, or else the line action's.
 * Undo put back shows none; Undo unanswered keeps the removal's toast with its Undo, since the
 * piece may still be out of the bag; Undo refused for stock says why in the piece's name.
 */
function toastOf(state: BagLineState, undone: AddToBagState): Toast | null {
  const removed = state?.ok ? state.removed : null
  if (undone && removed) {
    if (undone.ok) return null
    if (isConnectionFailure(undone)) return { kind: "removed", removed, unanswered: undone }
    const message = undone.code === "insufficient_inventory" ? removed.refused : undone.message
    return { kind: "failure", code: undone.code, message, line: null }
  }
  if (state === null || (state.ok && state.removed === null)) return null
  return state.ok
    ? { kind: "removed", removed: state.removed, unanswered: null }
    : { kind: "failure", code: state.code, message: state.message, line: state.line }
}

/** What the status region says: a quantity changed, or a piece put back. */
function announcementOf(state: BagLineState, undone: AddToBagState): string | null {
  if (undone?.ok) return undone.drawer.announcement
  return state?.ok && state.removed === null ? state.announcement : null
}

/**
 * The one action state every line form on the page shares, held around the page because a removed
 * line's form is gone when its answer arrives (ADR 0085), with the status region, the toast and
 * Undo's add (ADR 0086), and Update my bag's (ADR 0087). It draws the status region and the toast
 * first, whichever the bag shows, so both are in the page before anything is said in them, and stay
 * as the last line goes. While a press runs, every button is turned off and a second press is
 * dropped, and so is a press on a stopped button, which stays focusable. Any press ends the toast
 * on show, and a press of Update my bag clears the failure under a line.
 *
 * The focus: the line Undo puts back takes it on Remove. Otherwise, after an answer, the toast
 * takes it when the button pressed for it has gone, and the page's heading when the focus fell to
 * the page's body, as when Update my bag's notice goes with its button, or when the toast closes
 * while holding it. The heading is looked for inside these forms' own part of the page, since a
 * page Next keeps hidden holds an h1 of its own. A press made with the pointer leaves the page
 * where it was; one made with the keyboard scrolls to the heading, where the focus is.
 */
export function BagForms({
  lineIds,
  children,
}: {
  /** The lines the page draws: a failure of any other line has gone with its button. */
  lineIds: readonly string[]
  children: ReactNode
}) {
  const [answer, formAction, pending] = useGuardedActionState(changeBagLine, null, failedLine)
  const state = useAnswerOfThisVisit(answer)
  const [undoAnswer, undoAction, undoing] = useGuardedActionState(addToBag, null, failedPress)
  const undone = useAnswerOfThisVisit(undoAnswer)
  const [updateAnswer, updateAction, updating] = useGuardedActionState(updateBag, null, failedPress)
  const update = useAnswerOfThisVisit(updateAnswer)
  const [pressed, setPressed] = useState<Pressed | null>(null)
  const [undoPress, setUndoPress] = useState<UndoPress | null>(null)
  // Update my bag's answer before its latest press, while that press is the latest of any.
  const [updatePress, setUpdatePress] = useState<Readonly<{ before: BagUpdateState }> | null>(null)
  // The answer whose toast the shopper closed or ended with another press, and the one fading out.
  const [closed, setClosed] = useState<object | null>(null)
  const [leaving, setLeaving] = useState<object | null>(null)
  const byKeyboard = useRef(false)
  const scope = useRef<HTMLDivElement>(null)

  // Undo's answer counts while it answers the removal it was pressed for.
  const undoAnswered =
    undone !== null && undoPress?.state === state && undone !== undoPress.before ? undone : null
  // A toast is known by the answer it is read from.
  const key: object | null = undoAnswered ?? state
  const toast = key !== closed ? toastOf(state, undoAnswered) : null
  const shown: ShownToast | null = toast && key ? { toast, key, fading: leaving === key } : null
  const takesFocus =
    toast !== null &&
    (toast.kind === "removed" || toast.line === null || !lineIds.includes(toast.line))
  // Update my bag's own answer, once it differs from the one before its press.
  const updated = updatePress && update !== updatePress.before ? update : null
  const busy = pending || undoing || updating

  const focusHeading = useCallback(
    (scroll: boolean) => scope.current?.querySelector("h1")?.focus({ preventScroll: !scroll }),
    []
  )

  // After the line Undo put back has taken the focus, in its form's own effect, which runs first.
  useEffect(() => {
    if (key === null) return
    if (takesFocus) {
      // Undo, or Close where there is no Undo.
      scope.current?.querySelector<HTMLElement>("[data-toast] button")?.focus()
    } else if (document.activeElement === document.body) {
      focusHeading(byKeyboard.current)
    }
  }, [key, takesFocus, focusHeading])

  // Its notice gone with the button that held the focus, the heading takes it.
  useEffect(() => {
    if (updated && document.activeElement === document.body) focusHeading(byKeyboard.current)
  }, [updated, focusHeading])

  // A closed toast fades out, then ends.
  useEffect(() => {
    if (leaving === null) return
    const timer = setTimeout(() => setClosed(leaving), FADE_MS)
    return () => clearTimeout(timer)
  }, [leaving])

  const closeToast = useCallback(
    (closing: object) => {
      const focused = document.activeElement
      if (focused instanceof HTMLElement && focused.closest("[data-toast]")) {
        focusHeading(focused.matches(":focus-visible"))
      }
      setLeaving(closing)
    },
    [focusHeading]
  )

  /** Drops a press while another runs, or on a stopped button; otherwise notes how it was made. */
  const pressStarts = (event: SubmitEvent<HTMLFormElement>) => {
    const { submitter } = event
    if (busy || submitter?.getAttribute("aria-disabled") === "true") {
      event.preventDefault()
      return false
    }
    byKeyboard.current = submitter?.matches(":focus-visible") ?? false
    return true
  }
  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    if (!pressStarts(event)) return
    const data = new FormData(event.currentTarget, event.submitter)
    setPressed({ line: String(data.get("line")), quantity: Number(data.get("quantity")) })
    setUpdatePress(null)
    if (shown) closeToast(shown.key)
  }
  const onUndo = (event: SubmitEvent<HTMLFormElement>) => {
    if (!pressStarts(event)) return
    setUpdatePress(null)
    // Pressed again after an Undo that got no answer, its toast stays until the new answer.
    setUndoPress({ state, before: undoAnswered ? null : undone })
  }
  const onUpdate = (event: SubmitEvent<HTMLFormElement>) => {
    if (!pressStarts(event)) return
    setUpdatePress({ before: update })
    if (shown) closeToast(shown.key)
  }
  // Emptied while a press runs, so an answer the same as the last is said again. The waiting isn't
  // said: the pressed button shows it. After a press of Update my bag, its answer: the bag updated,
  // or why not, which shows under the notice too.
  const announcement = busy
    ? null
    : updatePress
      ? updated && (updated.ok ? updated.announcement : updated.message)
      : announcementOf(state, undoAnswered)
  return (
    <BagFormsContext
      value={{
        state: updatePress ? null : state,
        formAction,
        running: pending ? pressed : null,
        busy,
        onSubmit,
        restored: undoAnswered?.ok && state?.ok ? (state.removed?.undo?.variant ?? null) : null,
        updateAction,
        updating,
        onUpdate,
        updateFailure: updated && !updated.ok ? updated : null,
      }}
    >
      {/* A box of its own for the focus's searches: it draws nothing. A real block, not
          display: contents, since Next.js scrolls a new page to its top only when its first
          element has a box: one without reads as already in view, and the bag kept the scroll
          of the page before it. */}
      <div ref={scope}>
        <p role="status" aria-atomic="true" className="sr-only">
          {announcement}
        </p>
        <BagToast
          shown={shown}
          onClose={closeToast}
          undo={{ action: undoAction, pending: undoing, onSubmit: onUndo }}
        />
        {children}
      </div>
    </BagFormsContext>
  )
}

/**
 * What a line's form needs, and no more of the line, since all of it goes to the browser: the id of
 * the notice of what changed, where the line has one, in place of its words.
 */
export type LineForm = Pick<LineView, "id" | "variant" | "title" | "quantity" | "stepper"> &
  Readonly<{ noticeId: string | null }>

/** The id of the words that say why plus stops: the stop's own, or the notice of what changed. */
function stopReason(line: LineForm): string | undefined {
  return line.stepper?.note ? `note-${line.id}` : (line.noticeId ?? undefined)
}

/**
 * A line's form: minus and plus in the stepper, then Remove, each a submit button that names the
 * quantity a press asks for. A stopped button stays in place and focusable, and is tied to the
 * words that say why. Where there is nothing to step, the quantity stands in words.
 *
 * While its press runs the form is busy, which mutes the amounts that are about to change (the
 * page's classes), and the quantity shows the one asked for, in dust, or Remove reads "Removing"
 * with the spinner. Every line's buttons are turned off until the answer, and while Undo runs. A
 * failure stays under the line it was pressed on, so the toast is never its only copy.
 */
export function BagLineForm({ line, className }: { line: LineForm; className: string }) {
  const { state, formAction, running, busy, onSubmit, restored } = useBagForms()
  const { id, title, quantity, stepper } = line
  const remove = useRef<HTMLButtonElement>(null)
  const asked = running?.line === id ? running.quantity : null
  const removing = asked === 0
  const steppingTo = asked !== null && asked > 0 ? asked : null
  const locked = busy || undefined
  const failure = state && !state.ok && state.line === id ? state : null

  // The line Undo put back takes the focus the toast's Undo held.
  useEffect(() => {
    if (restored !== null && restored === line.variant) remove.current?.focus()
  }, [restored, line.variant])

  return (
    <form
      action={formAction}
      onSubmit={onSubmit}
      aria-busy={asked !== null || undefined}
      className={className}
    >
      <input type="hidden" name="line" value={id} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {stepper ? (
          // The stepper and its words stay together, 12 px apart, as the buy row's.
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div role="group" aria-label={`Quantity of ${title}`} className={stepperFrame}>
              <button
                type="submit"
                name="quantity"
                value={stepper.down ?? quantity}
                aria-label={`Decrease quantity of ${title}`}
                aria-disabled={stepper.down === null || locked}
                aria-describedby={stepper.down === null ? `quantity-${id}` : undefined}
                className={stepButton}
              >
                <MinusIcon aria-hidden="true" focusable="false" />
              </button>
              <span
                id={`quantity-${id}`}
                className={`w-8 text-center font-bold tabular-nums ${steppingTo ? "text-dust" : ""}`}
              >
                <span className="sr-only">Quantity </span>
                {steppingTo ?? quantity}
              </span>
              <button
                type="submit"
                name="quantity"
                value={stepper.up ?? quantity}
                aria-label={`Increase quantity of ${title}`}
                aria-disabled={stepper.up === null || locked}
                aria-describedby={stepper.up === null ? stopReason(line) : undefined}
                className={stepButton}
              >
                <PlusIcon aria-hidden="true" focusable="false" />
              </button>
            </div>
            {stepper.note ? (
              // At the stop the words say why, at 500 in kajal, as the buy row's do; dust while the
              // press that may change them runs.
              <p
                id={`note-${id}`}
                className={
                  stepper.up === null
                    ? "text-small font-medium text-kajal in-aria-busy:text-dust"
                    : "text-small text-dust"
                }
              >
                {stepper.note}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-small text-dust">Quantity {quantity}</p>
        )}
        <button
          ref={remove}
          type="submit"
          name="quantity"
          value={0}
          aria-label={`${removing ? "Removing" : "Remove"} ${title}`}
          aria-disabled={locked}
          // Its words start on the line's edge when it goes under the stepper.
          className={`${quietLink} -ml-2`}
        >
          {removing ? <Spinner /> : <TrashIcon aria-hidden="true" focusable="false" />}
          {removing ? "Removing" : "Remove"}
        </button>
      </div>
      {failure ? (
        <div className="mt-3">
          <ActionFailure failure={failure} />
        </div>
      ) : null}
    </form>
  )
}

// Update my bag (DESIGN.md, A changed bag): primary and large, the notice's width on a phone, its
// label's from 768 px with a 192 px floor, so "Updating" with its spinner keeps the button's width.
// Below 768 px its form reaches under the notice's icon, back by the icon's 20 px and the 12 px gap,
// which grow with the text, and its side padding keeps near its share of the screen, so with the
// text enlarged the label keeps its room; the spinner goes over "Updating" when both don't fit.
const UPDATE_FORM = "mt-4 max-md:-ml-8"
const UPDATE_BUTTON = `${buttonVariants({ size: "lg" })} w-full flex-wrap ${phoneInset8} md:w-auto md:min-w-48`

/**
 * The changed bag's Update my bag (ADR 0087): every line's fix as hidden fields, as the server wrote
 * them, and the one button that posts them, so it works before the page's scripts arrive too.
 * Pressed, it reads "Updating" with the spinner, and its form is busy, which mutes the sums and the
 * changed lines' amounts (the page's classes). It is turned off while another press runs.
 */
export function BagUpdate({ fixes }: { fixes: readonly LineFix[] }) {
  const { busy, updateAction, updating, onUpdate } = useBagForms()
  return (
    <form
      action={updateAction}
      onSubmit={onUpdate}
      aria-busy={updating || undefined}
      data-bag-update=""
      className={UPDATE_FORM}
    >
      {fixes.map((fix) => (
        <Fragment key={fix.line}>
          <input type="hidden" name="line" value={fix.line} />
          <input type="hidden" name="quantity" value={fix.quantity} />
        </Fragment>
      ))}
      <button
        type="submit"
        aria-busy={updating || undefined}
        aria-disabled={(busy && !updating) || undefined}
        className={UPDATE_BUTTON}
      >
        {updating ? <Spinner /> : null}
        {updating ? "Updating" : "Update my bag"}
      </button>
    </form>
  )
}

/**
 * Why Update my bag failed, under the changed bag's notice and not inside it, so its own box keeps
 * the notice's width at any text size. The page's status region says it.
 */
export function BagUpdateFailure() {
  const { updateFailure } = useBagForms()
  return updateFailure ? (
    <div className="mt-3">
      <ActionFailure failure={updateFailure} />
    </div>
  ) : null
}
