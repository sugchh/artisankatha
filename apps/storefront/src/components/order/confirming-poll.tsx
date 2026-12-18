"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, type ReactNode } from "react"

import type { ConfirmingAnswer, PollLine } from "@/lib/confirming"
import { tallLink } from "@/lib/layout"

// The payment-confirming page's island (ADR 0138): it asks the attempt's route handler at once and
// then every interval for up to a minute. On `placed` the handler has dropped the cart cookie when
// it named the paid bag, and the island replaces the address with the order's page; on `ended` the
// attempt finished without an order, and the island asks the server for the page again, whose
// heading then takes the focus; a request that failed is no answer, and it asks again. Each
// request waits no longer than what is left of the minute, and stops when the page goes. When the
// minute is over it stops, says where to look, and the pill's dots stop with it. No timer, spinner
// or count shows: the server's sentence stands, and the island adds one line in a polite status
// region, empty in the server's render, so that what it says once it runs is announced. The line's
// room is as tall as its longest sentence from the first paint, so nothing moves when it speaks.
// Every word and both durations come from the server.

export type PollDeps = Readonly<{
  path: string
  intervalMs: number
  windowMs: number
  fetch: typeof globalThis.fetch
  sleep: (ms: number) => Promise<void>
  now: () => number
  signal: AbortSignal
}>

type PollResult =
  | Exclude<ConfirmingAnswer, { state: "confirming" }>
  | {
      state: "timed_out" | "aborted"
    }

/** Asks until the attempt converts or ends, the window closes, or the page goes away. */
export async function pollAttempt(deps: PollDeps): Promise<PollResult> {
  const started = deps.now()
  for (;;) {
    if (deps.signal.aborted) return { state: "aborted" }
    const left = deps.windowMs - (deps.now() - started)
    const answer = await ask(deps, Math.max(1, left))
    if (answer && answer.state !== "confirming") return answer
    await deps.sleep(deps.intervalMs)
    if (deps.signal.aborted) return { state: "aborted" }
    if (deps.now() - started >= deps.windowMs) return { state: "timed_out" }
  }
}

// A path of this site: a "/" that no second "/" or "\" follows, with no "\" and no control
// character anywhere, since the URL parser drops a tab or a newline and would read "/\t/host" as
// another site.
const SAME_SITE_PATH = /^\/(?![/\\])[^\\\u0000-\u001f\u007f]*$/

// One answer of the route handler, or null for none: a request that failed or ran out of time, an
// answer other than 200, or a body of another shape. A placed answer names a path of this site;
// anything that could leave it is no answer.
async function ask(deps: PollDeps, deadlineMs: number): Promise<ConfirmingAnswer | null> {
  let response: Response
  try {
    const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(deadlineMs)])
    response = await deps.fetch(deps.path, { cache: "no-store", signal })
  } catch {
    return null
  }
  if (response.status !== 200) return null
  const body: unknown = await response.json().catch(() => null)
  if (typeof body !== "object" || body === null || !("state" in body)) return null
  if (body.state === "confirming" || body.state === "ended") return { state: body.state }
  if (body.state === "placed" && "href" in body && typeof body.href === "string") {
    return SAME_SITE_PATH.test(body.href) ? { state: "placed", href: body.href } : null
  }
  return null
}

type ConfirmingWords = Readonly<{
  /** While it asks: the page moves on by itself. */
  waiting: PollLine
  /** Once the minute is over: where to look. */
  timedOut: PollLine
  /** The moment before it moves to the order's page. */
  opening: PollLine
}>

/** Which of its lines the island shows: the words' own keys. */
type Phase = keyof ConfirmingWords

const PHASES = ["waiting", "timedOut", "opening"] as const satisfies readonly Phase[]

/** A line's words, with the way to Your orders where it names it. */
function LineWords({ line }: { line: PollLine }) {
  return (
    <>
      {line.before}
      {line.link ? (
        <>
          {" "}
          <Link
            href={{ pathname: line.link.href }}
            prefetch={false}
            className={`${tallLink} font-bold`}
          >
            {line.link.label}
          </Link>{" "}
          {line.after}
        </>
      ) : null}
    </>
  )
}

/**
 * The island's one line, in a polite status region that is empty before the poll starts. The
 * other lines stand in the same cell, unseen, so the room is the longest one's from the start. The
 * region names its phase, which the page's pill reads to stop its dots.
 */
export function ConfirmingView({ phase, words }: { phase: Phase | null; words: ConfirmingWords }) {
  return (
    <div className="mt-4 grid max-w-measure text-body text-dust">
      {PHASES.map((key) => (
        <p key={key} aria-hidden="true" className="invisible [grid-area:1/1]">
          <LineWords line={words[key]} />
        </p>
      ))}
      <p role="status" data-phase={phase ?? undefined} className="[grid-area:1/1]">
        {phase ? <LineWords line={words[phase]} /> : null}
      </p>
    </div>
  )
}

// Set as the poll asks the server for the page again; the heading drawn next takes the focus.
let focusNextHeading = false

/**
 * The page's one heading. One drawn after the poll asked for the page again takes the focus, so a
 * screen reader hears what happened; a page opened afresh leaves the focus where it is.
 */
export function OutcomeHeading({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!focusNextHeading) return
    focusNextHeading = false
    heading.current?.focus()
  }, [])
  return (
    <h1 ref={heading} tabIndex={-1} className="max-w-measure text-h1 text-kajal">
      {children}
    </h1>
  )
}

type ConfirmingPollProps = Readonly<{
  path: string
  intervalMs: number
  windowMs: number
  words: ConfirmingWords
  /** The line it shows once it runs: the wait, or, for an attempt already placed, the move. */
  first: "waiting" | "opening"
}>

export function ConfirmingPoll({ path, intervalMs, windowMs, words, first }: ConfirmingPollProps) {
  const [phase, setPhase] = useState<Phase | null>(null)
  const router = useRouter()

  useEffect(() => {
    const controller = new AbortController()
    const poll = pollAttempt({
      path,
      intervalMs,
      windowMs,
      fetch: (input, init) => window.fetch(input, init),
      sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
      now: () => Date.now(),
      signal: controller.signal,
    })
    // The line appears once the island runs: the server's render, and a browser without scripts,
    // show the server's sentence alone.
    const shown = window.setTimeout(() => setPhase((current) => current ?? first), 0)
    void poll.then((result) => {
      if (result.state === "placed") {
        setPhase("opening")
        window.location.replace(result.href)
      } else if (result.state === "ended") {
        focusNextHeading = true
        router.refresh()
      } else if (result.state === "timed_out") {
        setPhase("timedOut")
      }
    })
    return () => {
      window.clearTimeout(shown)
      controller.abort()
    }
  }, [path, intervalMs, windowMs, first, router])

  return <ConfirmingView phase={phase} words={words} />
}
