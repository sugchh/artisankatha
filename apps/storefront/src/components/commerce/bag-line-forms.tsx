"use client"

import { MinusIcon, PlusIcon, TrashIcon } from "lucide-react"
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react"

import { ActionFailure } from "@/components/feedback/action-failure"
import { quietLink, stepButton, stepperFrame } from "@/components/ui/button-variants"
import { Spinner } from "@/components/ui/spinner"
import {
  isConnectionFailure,
  useAnswerOfThisVisit,
  useGuardedActionState,
  type GuardFailure,
} from "@/lib/action-state"
import { changeBagLine, type BagLineState } from "@/lib/actions/bag"
import type { LineView } from "@/lib/bag"

/** The press an action runs for: its line, and the quantity it asks for, nought for Remove. */
type Pressed = Readonly<{ line: string; quantity: number }>

type BagFormsValue = Readonly<{
  /** The last answer, for the visit it was given on. */
  state: BagLineState
  formAction: (payload: FormData) => void
  running: Pressed | null
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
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

/**
 * The one action state every line form on the page shares, held around the page because a removed
 * line's form is gone when its answer arrives (ADR 0085). While a press runs, every line's
 * buttons are turned off and a second press is dropped, and so is a press on a stopped button,
 * which stays focusable. When an answer takes away the button that held the focus, as a removal
 * does, the focus goes to the page's heading, looked for inside these forms' own part of the page:
 * a page Next keeps hidden holds an h1 of its own. A press made with the pointer leaves the page
 * where it was; one made with the keyboard scrolls to the heading, where the focus is.
 */
export function BagForms({ children }: { children: ReactNode }) {
  const [answer, formAction, pending] = useGuardedActionState(changeBagLine, null, failedLine)
  const state = useAnswerOfThisVisit(answer)
  const [pressed, setPressed] = useState<Pressed | null>(null)
  const byKeyboard = useRef(false)
  const scope = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (state && document.activeElement === document.body) {
      scope.current?.querySelector("h1")?.focus({ preventScroll: !byKeyboard.current })
    }
  }, [state])

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    const { submitter } = event
    if (pending || submitter?.getAttribute("aria-disabled") === "true") {
      event.preventDefault()
      return
    }
    byKeyboard.current = submitter?.matches(":focus-visible") ?? false
    const data = new FormData(event.currentTarget, submitter)
    setPressed({ line: String(data.get("line")), quantity: Number(data.get("quantity")) })
  }

  return (
    <BagFormsContext value={{ state, formAction, running: pending ? pressed : null, onSubmit }}>
      {/* A box of its own only for that search: it draws nothing. */}
      <div ref={scope} className="contents">
        {children}
      </div>
    </BagFormsContext>
  )
}

/**
 * What the status region says for an answer: the quantity and the sum, the removal, or why not. A
 * press that got no answer says nothing here: its notice takes the focus, and is read there.
 */
function announcementOf(state: BagLineState): string | null {
  if (state === null) return null
  if (!state.ok) return isConnectionFailure(state) ? null : state.message
  return state.removed ? state.removed.message : state.announcement
}

/**
 * The page's one status region for a press's answer, which the page draws first in both of its
 * states. It is emptied while a press runs, so an answer the same as the last is said again. The
 * waiting itself isn't said: the pressed line shows it.
 */
export function BagStatus() {
  const { state, running } = useBagForms()
  return (
    <p role="status" aria-atomic="true" className="sr-only">
      {running ? null : announcementOf(state)}
    </p>
  )
}

/**
 * What a line's form needs, and no more of the line, since all of it goes to the browser: the id of
 * the notice of what changed, where the line has one, in place of its words.
 */
export type LineForm = Pick<LineView, "id" | "title" | "quantity" | "stepper"> &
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
 * with the spinner. Every line's buttons are turned off until the
 * answer. A failure stays under the line it was pressed on.
 */
export function BagLineForm({ line, className }: { line: LineForm; className: string }) {
  const { state, formAction, running, onSubmit } = useBagForms()
  const { id, title, quantity, stepper } = line
  const asked = running?.line === id ? running.quantity : null
  const removing = asked === 0
  const steppingTo = asked !== null && asked > 0 ? asked : null
  const locked = running !== null || undefined
  const failure = state && !state.ok && state.line === id ? state : null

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
