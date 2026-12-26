import { unstable_isUnrecognizedActionError } from "next/navigation"
import { useActionState, useEffect, useMemo, useRef, useState, type RefObject } from "react"

import { useHydrated } from "@/lib/hydrated"

// A form's server action, guarded so that a request that fails in the
// browser answers in the form's own failure slot (04 E.1; ADR-113, ADR-330).
// useActionState rethrows a rejected action in render, which would take the
// page to its error boundary and throw away what was typed; the guard turns
// two errors into the form's own failure state instead, built from what was
// submitted, so the form keeps its input:
//
// - Every deploy rotates the server actions' ids, so a page left open
//   across one calls an id the new build does not have, and Next throws its
//   unrecognised-action error: the stale-action notice, "This page is out
//   of date. Refresh it to carry on.", information, since nothing the
//   shopper did went wrong.
// - A request that gets no answer (no connection, a request dropped on the
//   way or its answer cut off) rejects with the browser's network error, a
//   TypeError by the Fetch standard: the connection notice, "We didn't hear
//   back from the stall" over "Check your connection, then try again.", an
//   error. It never says nothing changed: with the answer lost, the store
//   cannot tell whether the press arrived.
//
// Every other error goes through: an error the server threw arrives rebuilt
// as a plain Error with its digest, and a redirect is Next's own error,
// which the router follows.
//
// The form keeps working without JavaScript (03 §5.1): the server's render
// and the first render in the browser hand useActionState the server action
// itself, which React posts as a plain form, and the guard wraps it only
// once the page has hydrated, when either error can be met at all.

/**
 * The guard's two notices (05 §7.7), the same on every form, which a
 * failure's kind, title and focus are read from: the stale-action notice,
 * information, since nothing the shopper did went wrong; and the connection
 * notice, an error, its title over its line, which takes the focus, since
 * the press got no answer (ADR-330). A failure state carries the line as its
 * message.
 */
const GUARD_NOTICES = {
  stale_action: {
    kind: "info",
    title: null,
    message: "This page is out of date. Refresh it to carry on.",
    unanswered: false,
  },
  connection_failed: {
    kind: "danger",
    title: "We didn't hear back from the stall",
    message: "Check your connection, then try again.",
    unanswered: true,
  },
} as const

/** The codes a form's failure state carries for the guard's two notices, beside its action's own codes. */
export type GuardCode = keyof typeof GUARD_NOTICES

/** What the guard hands a form's failure builder: the notice's code and its line. */
export type GuardFailure = Readonly<{ code: GuardCode; message: string }>

/** The stale-action notice's words, the same on every form. */
export const STALE_ACTION_MESSAGE = GUARD_NOTICES.stale_action.message

/** The guard's notice for a failure's code, or null for one of the action's own. */
function guardNotice(code: string) {
  return Object.hasOwn(GUARD_NOTICES, code) ? GUARD_NOTICES[code as GuardCode] : null
}

/** The notice a form's failure shows as (05 §7.7): the guard's own kind, and an error for every failure of the action's own. */
export function failureKind(code: string): "info" | "danger" {
  return guardNotice(code)?.kind ?? "danger"
}

/** A failure's title over its line, which only the connection notice has. */
export function failureTitle(code: string): string | null {
  return guardNotice(code)?.title ?? null
}

/** A failure whose request got no answer: its notice takes the focus (ADR-330). */
export function isConnectionFailure<Failure extends Readonly<{ code: string }>>(
  failure: Failure | null
): failure is Failure & Readonly<{ code: "connection_failed" }> {
  return failure !== null && guardNotice(failure.code)?.unanswered === true
}

/** A failure the guard built, which the press's action never answered: a request with no answer, or a page left open across a deploy. */
export function isGuardFailure(failure: Readonly<{ code: string }> | null): boolean {
  return failure !== null && guardNotice(failure.code) !== null
}

/** The failure state of a press that keeps nothing typed, since it posts hidden fields alone: the notice and its line. */
export const failedPress = (_payload: unknown, failure: GuardFailure) =>
  ({ ok: false, ...failure }) as const

type FormAction<State, Payload> = (state: Awaited<State>, payload: Payload) => Promise<State>

/**
 * The guard's code for an error a call of a server function met before any answer: the server no
 * longer has the function, or the request got no answer. Null for every other error, a redirect's
 * included.
 */
export function guardCodeOf(error: unknown): GuardCode | null {
  if (unstable_isUnrecognizedActionError(error)) return "stale_action"
  if (error instanceof TypeError) return "connection_failed"
  return null
}

/** The action, answering `onFailure(payload, failure)` when the server no longer has it or the request gets no answer. */
export function guardAction<State, Payload>(
  action: FormAction<State, Payload>,
  onFailure: (payload: Payload, failure: GuardFailure) => State
): FormAction<State, Payload> {
  return async (state, payload) => {
    try {
      return await action(state, payload)
    } catch (error) {
      const code = guardCodeOf(error)
      if (code === null) throw error
      return onFailure(payload, { code, message: GUARD_NOTICES[code].message })
    }
  }
}

/** useActionState for a server action, guarded once hydrated. `onFailure` is a stable function: define it outside the component. */
export function useGuardedActionState<State, Payload>(
  action: FormAction<State, Payload>,
  initialState: Awaited<State>,
  onFailure: (payload: Payload, failure: GuardFailure) => State
) {
  const hydrated = useHydrated()
  const guarded = useMemo(() => guardAction(action, onFailure), [action, onFailure])
  return useActionState(hydrated ? guarded : action, initialState)
}

/**
 * Moves the focus to an answer's notice as it appears (ADR-330), once for
 * each answer: a page Next shows again keeps the answer it focused, and a
 * second press is a new answer, focused again. Null focuses nothing.
 */
export function useFocusOnAnswer(target: RefObject<HTMLElement | null>, answer: object | null) {
  const focused = useRef<object | null>(null)
  useEffect(() => {
    if (answer === null || focused.current === answer) return
    focused.current = answer
    target.current?.focus()
  }, [target, answer])
}

/**
 * An action's answer for the visit it was given on. With Cache Components
 * Next keeps a route a shopper leaves mounted but hidden, and shows it again,
 * with its state, when they come back by a link or by Back: an answer that
 * confirmed something then (the bag drawer, the toast after a removal, a refusal)
 * would be shown again over a bag that has changed since. A hidden route's
 * effects are cleaned up, so the cleanup marks the answer as left, and a
 * return shows the form as it was before any answer. A new answer is a new
 * object, and shows. A form's fields come from the action's own state, since what
 * was typed stays (ADR 0095).
 *
 * The mark is made a microtask after the cleanup and withdrawn by an effect
 * that runs first: React's development double-mount, and a change of answer,
 * clean an effect up and run it again in one pass, and neither is a visit
 * that ended.
 */
export function useAnswerOfThisVisit<State>(state: State): State | null {
  const [left, setLeft] = useState<State | null>(null)
  const leaving = useRef<object | null>(null)
  useEffect(() => {
    leaving.current = null
    return () => {
      const mark = {}
      leaving.current = mark
      queueMicrotask(() => {
        if (leaving.current === mark) setLeft(state)
      })
    }
  }, [state])
  return state === left ? null : state
}
