"use client"

import { ClockIcon } from "lucide-react"
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"

import { subscribeNever } from "@/lib/hydrated"
import { HOLD_BAR_SLOT } from "@/lib/layout"
import { HOLD_BAR, HOLD_WARNINGS, secondsUntil, type PaymentHold } from "@/lib/payment-hold"

// The payment hold is a time limit (WCAG 2.2.1; DESIGN.md, Hold bar; ADR 0137). While it runs, the
// bar at the top of the checkout counts down the minutes and seconds left. It is drawn into the
// root layout's slot above the header, and the whole of it is hidden from assistive technology: a
// screen reader hears the sentence with the clock time instead, which Pay names as its
// description, and a polite and then an assertive live region say once each that time runs low.
// At nought the bar and the sentence go, and the form says the hold has run out
// (use-payment-hold.tsx).
//
// The count starts from the seconds the server answered with, read on its own clock, and runs on
// the browser's clock from the moment the answer arrived, so a phone whose clock is wrong still
// counts the hold the backend keeps. Each answer, the same attempt's included, starts it again.
// Once the window hands back a payment the count stops where it is: the bar stays, so nothing
// moves under Pay, and no warning comes while the store confirms (ADR 0138).

/** The sentence with the clock time, which Pay names as its description while the hold runs. */
export const HOLD_SENTENCE_ID = "hold-sentence"

export type HoldCountdownProps = Readonly<{
  /** The answer's hold: the seconds left as the server answered, and the sentence with the clock time. */
  attempt: Pick<PaymentHold, "seconds_left" | "hold">
  /** Called once the count reaches nought, so the form may say the hold has run out. */
  onLapse?: () => void
  /** The shopper has paid: the count stops where it is. */
  stopped?: boolean
}>

/** The seconds left as the bar shows them, in minutes and seconds: "9:42". */
export function minutesAndSeconds(left: number): string {
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
}

/**
 * The bar sticks to the top of the screen while it keeps the lines it is drawn with and the screen
 * is at least 30em tall: two lines need 19.75em of width below 768 px, and one line 26.9em from it.
 * Short of either, its top is far above the screen, so it scrolls away with the page, as with the
 * text enlarged on a phone, and covers nothing.
 */
const PINNED_TOP =
  "top-[min(0px,(100svh_-_30rem)*99999,(100vw_-_19.75rem)*99999)] md:top-[min(0px,(100svh_-_30rem)*99999,(100vw_-_26.9rem)*99999)]"

/**
 * Writes the bar's height on the root while it is pinned, for the root's top scroll padding
 * (theme.css), so a focused control never stops behind it. A bar that scrolls away, or that Next
 * hides with its page, counts nothing.
 */
function usePinnedHeight() {
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = bar.current
    if (!element) return
    const root = document.documentElement
    const measure = () => {
      const pinned = parseFloat(getComputedStyle(element).top) >= 0
      const height = pinned ? element.getBoundingClientRect().height : 0
      root.style.setProperty("--hold-bar-height", `${height}px`)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    // The screen's height decides the pin as well, and changes no size of the bar's own.
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
      root.style.removeProperty("--hold-bar-height")
    }
  }, [])
  return bar
}

/** The bar at the top of the checkout, hidden whole from assistive technology. */
export function HoldBar({ left }: Readonly<{ left: number }>) {
  const bar = usePinnedHeight()
  return (
    <div
      ref={bar}
      data-hold-bar
      aria-hidden="true"
      className={`sticky ${PINNED_TOP} z-30 flex min-h-18 items-center gap-3 border-b-1 border-jute bg-haldi-soft px-5 py-3 text-kajal md:min-h-14 md:justify-center md:gap-2 md:px-8`}
    >
      <ClockIcon size={20} className="size-5 shrink-0" focusable="false" />
      <p className="text-body font-bold md:font-medium">
        <span className="md:hidden">{HOLD_BAR.phone.before}</span>
        <span className="max-md:hidden">{HOLD_BAR.wide.before}</span>{" "}
        <span className="font-bold tabular-nums">{minutesAndSeconds(left)}</span>
        <span className="max-md:hidden"> {HOLD_BAR.wide.after}</span>
        <span className="block text-small font-normal md:hidden">{HOLD_BAR.phone.note}</span>
      </p>
    </div>
  )
}

/**
 * What the hold says at Pay for the seconds left: the sentence while it runs, and the two live
 * regions, there from the start so that each announcement is heard.
 */
export function HoldView({ left, sentence }: Readonly<{ left: number; sentence: string }>) {
  const over = left === 0
  const { polite, assertive } = HOLD_WARNINGS
  return (
    <div data-hold={over ? "lapsed" : "live"}>
      {over ? null : (
        <p id={HOLD_SENTENCE_ID} className="sr-only">
          {sentence}
        </p>
      )}
      <p role="status" aria-atomic="true" className="sr-only">
        {!over && left <= polite.atSeconds ? polite.text : null}
      </p>
      <p role="alert" aria-atomic="true" className="sr-only">
        {!over && left <= assertive.atSeconds ? assertive.text : null}
      </p>
    </div>
  )
}

const findSlot = () => document.getElementById(HOLD_BAR_SLOT)
const noSlot = () => null

/** The hold's count: the bar in the page's slot, and the words at Pay. */
export function HoldCountdown({ attempt, onLapse, stopped = false }: HoldCountdownProps) {
  // The count shown is the server's until the clock is first read, and again for each new answer
  // until its clock is.
  const [clock, setClock] = useState({ attempt, left: attempt.seconds_left })
  const left = clock.attempt === attempt ? clock.left : attempt.seconds_left
  // The page's slot, read once the island runs in the browser: none in the server's HTML.
  const slot = useSyncExternalStore(subscribeNever, findSlot, noSlot)
  const lapse = useEffectEvent(() => onLapse?.())
  // Each answer's deadline on the browser's clock, fixed when its count first starts. Next keeps a
  // checkout the shopper leaves hidden, and showing it again runs the effect again: the count goes
  // on from where the time has got to, and doesn't start over.
  const fixed = useRef<Readonly<{ attempt: typeof attempt; deadline: number }>>(null)

  useEffect(() => {
    if (stopped) return
    if (fixed.current?.attempt !== attempt) {
      fixed.current = { attempt, deadline: Date.now() + attempt.seconds_left * 1000 }
    }
    const { deadline } = fixed.current
    const tick = () => {
      const seconds = secondsUntil(deadline, Date.now())
      setClock({ attempt, left: seconds })
      return seconds === 0
    }
    if (tick()) {
      lapse()
      return
    }
    function step() {
      if (!tick()) return
      stop()
      lapse()
    }
    // A browser slows a hidden tab's timers, as while the shopper pays in a UPI app, so the count
    // reads the clock again as the page shows.
    function onShown() {
      if (document.visibilityState === "visible") step()
    }
    function stop() {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onShown)
    }
    const timer = window.setInterval(step, 1000)
    document.addEventListener("visibilitychange", onShown)
    return stop
  }, [attempt, stopped])

  return (
    <>
      {slot && left > 0 ? createPortal(<HoldBar left={left} />, slot) : null}
      <HoldView left={left} sentence={attempt.hold} />
    </>
  )
}
