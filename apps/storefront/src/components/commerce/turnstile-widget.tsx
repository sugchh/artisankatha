"use client"

import { CircleAlertIcon, ShieldCheckIcon } from "lucide-react"
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react"

import { SMALL_NOTICE_BOX } from "@/components/ui/notice"
import { Spinner } from "@/components/ui/spinner"

// Cloudflare's security check (Turnstile) on the three forms a robot would abuse (ADR 0135): a
// cash order, and Register and Forgot, which send email. Cloudflare's script renders its widget
// into this island and hands it a token, which goes into a hidden field of the form, for the
// form's Server Function to send on to the backend. The backend asks Cloudflare whether the token
// is good, so an expired or failed check empties the field and the backend refuses the form.
//
// Cash on delivery renders the check once it is chosen (TurnstileWidget). Register and Forgot load
// it on the shopper's first touch of the form (TurnstileOnFirstTouch): a focus or an input in one
// of its fields, a password manager's fill too, or its first submission. A field that already
// holds what the shopper typed before the page's scripts ran starts it at once. What the page
// filled in again after a refusal is no touch. So Cloudflare's script stays out of a page's load.
// The row appears with the check, between the fields and the button, in the frame of the touch or
// the choice. Either way a submission before the token is in is held, and sent once it is; one
// after the check failed goes on, for the backend to refuse.
//
// Cloudflare draws its widget only when the check needs the shopper ("interaction-only"): the
// standard 300 px widget where there's room, the compact one below that. Otherwise the check runs
// unseen, and the row under the box says how it stands (DESIGN.md, Security check): running,
// "Security check complete" with a neem shield once the token is in, or that it couldn't load, in
// the words of the form it guards. The row is a status region, so a screen reader hears the
// change. The old store's widget, with the held press at checkout too and the row in DESIGN.md's
// small notice box.

const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

type TurnstileApi = Readonly<{
  render: (container: HTMLElement, options: Record<string, unknown>) => string
  remove: (widgetId: string) => void
}>

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loading: Promise<TurnstileApi> | undefined

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script")
    script.src = TURNSTILE_SCRIPT
    script.async = true
    script.onload = () => {
      if (window.turnstile) resolve(window.turnstile)
      else reject(new Error("api.js loaded without turnstile"))
    }
    script.onerror = () => {
      loading = undefined
      reject(new Error("api.js did not load"))
    }
    document.head.append(script)
  })
  return loading
}

type CheckProps = Readonly<{
  siteKey: string
  action: string
  /** What to do when the check cannot load, in the words of the form it guards. */
  unavailable: string
}>

type CheckState = Readonly<{
  box: RefObject<HTMLDivElement | null>
  token: string
  failed: boolean
}>

/** Renders Cloudflare's widget into the box once the check has started, and follows its token. */
function useTurnstile(siteKey: string, action: string, started: boolean): CheckState {
  const box = useRef<HTMLDivElement>(null)
  const [token, setToken] = useState("")
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!started) return
    let cancelled = false
    let widgetId: string | undefined
    let api: TurnstileApi | undefined
    loadTurnstile().then(
      (turnstile) => {
        const container = box.current
        if (cancelled || !container) return
        api = turnstile
        widgetId = turnstile.render(container, {
          sitekey: siteKey,
          action,
          theme: "light",
          size: container.clientWidth >= 300 ? "normal" : "compact",
          appearance: "interaction-only",
          callback: (value: string) => setToken(value),
          "expired-callback": () => setToken(""),
          "timeout-callback": () => setToken(""),
          "error-callback": () => {
            setToken("")
            setFailed(true)
          },
        })
      },
      () => {
        if (!cancelled) setFailed(true)
      }
    )
    return () => {
      cancelled = true
      if (widgetId && api) api.remove(widgetId)
    }
  }, [siteKey, action, started])

  return { box, token, failed }
}

// The row: DESIGN.md's small notice box, its edge the wash's own so forced colours keep the box,
// a 16 px icon at stroke 2.25 on the words' first line, the spinner at the same 16 px.
const ROW = `${SMALL_NOTICE_BOX} border-transparent bg-clip-padding text-kajal [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0`
const ICON = { size: 16, strokeWidth: 2.25, "aria-hidden": true, focusable: false } as const

/** The box Cloudflare draws into when the check needs the shopper, and the row saying how it stands. */
function CheckRow({ check, unavailable }: { check: CheckState; unavailable: string }) {
  const { box, token, failed } = check
  return (
    <div>
      <div ref={box} role="group" aria-label="Security check" className="w-full" />
      <p role="status" className={`${ROW} ${failed && !token ? "bg-rani-soft" : "bg-khadi"}`}>
        {token ? (
          <>
            <ShieldCheckIcon {...ICON} className="text-neem" />
            Security check complete
          </>
        ) : failed ? (
          <>
            <CircleAlertIcon {...ICON} className="text-rani" />
            {unavailable}
          </>
        ) : (
          <>
            <Spinner />
            Running a quick security check
          </>
        )}
      </p>
    </div>
  )
}

/**
 * Holds a submission of the token field's form until the check hands it a token, then sends it by
 * the button that was pressed. A submission once the token is in, or after the check failed, goes
 * on as it is. React's form action skips a submit event whose default is prevented.
 */
function useHeldSubmission(
  tokenField: RefObject<HTMLInputElement | null>,
  check: CheckState,
  onSubmit?: () => void
) {
  const held = useRef<{ submitter: HTMLElement | null } | null>(null)

  const hold = useEffectEvent((event: SubmitEvent) => {
    onSubmit?.()
    if (check.token || check.failed) {
      held.current = null
      return
    }
    event.preventDefault()
    held.current = { submitter: event.submitter }
  })

  useEffect(() => {
    const form = tokenField.current?.form
    if (!form) return
    form.addEventListener("submit", hold)
    return () => form.removeEventListener("submit", hold)
  }, [tokenField])

  // Once the token is in its field, a held submission goes, by the button that was pressed.
  useEffect(() => {
    const submission = held.current
    if (!check.token || !submission) return
    held.current = null
    tokenField.current?.form?.requestSubmit(submission.submitter)
  }, [check.token, tokenField])
}

/** The check as it renders, holding a press until its token is in: cash on delivery once chosen. */
export function TurnstileWidget({ siteKey, action, unavailable }: CheckProps) {
  const tokenField = useRef<HTMLInputElement>(null)
  const check = useTurnstile(siteKey, action, true)
  useHeldSubmission(tokenField, check)
  return (
    <>
      <CheckRow check={check} unavailable={unavailable} />
      <input ref={tokenField} type="hidden" name="turnstile_token" value={check.token} />
    </>
  )
}

/** The fields whose focus or input starts the check: each stands above its row. */
const FIELD_SELECTOR = "input, select, textarea"

/** Whether a field holds words its page did not put there: typed or filled before the island mounted. */
const typedIn = (form: HTMLFormElement) =>
  [...form.elements].some(
    (field) =>
      (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
      field.value !== field.defaultValue
  )

/** The check on the shopper's first touch of its form: Register and Forgot. */
export function TurnstileOnFirstTouch({ siteKey, action, unavailable }: CheckProps) {
  const tokenField = useRef<HTMLInputElement>(null)
  const [started, setStarted] = useState(false)
  const check = useTurnstile(siteKey, action, started)
  // A first submission starts the check too, and waits for its token.
  useHeldSubmission(tokenField, check, () => setStarted(true))

  useEffect(() => {
    const form = tokenField.current?.form
    if (started || !form) return
    if (typedIn(form)) {
      setStarted(true)
      return
    }
    const onTouch = (event: Event) => {
      if (event.target instanceof Element && event.target.matches(FIELD_SELECTOR)) setStarted(true)
    }
    form.addEventListener("focusin", onTouch)
    form.addEventListener("input", onTouch)
    return () => {
      form.removeEventListener("focusin", onTouch)
      form.removeEventListener("input", onTouch)
    }
  }, [started])

  return (
    <>
      {started ? <CheckRow check={check} unavailable={unavailable} /> : null}
      <input ref={tokenField} type="hidden" name="turnstile_token" value={check.token} />
    </>
  )
}
