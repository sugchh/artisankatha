"use client"

import { useEffect, useState } from "react"

import { flushLink } from "@/components/ui/button-variants"

// The code step's resend (ADR 0130): the backend sends a code at most once a minute, so until then
// one still line says so, and once the minute is up Send a new code takes its place, the submit of
// the server-drawn form around this island. Nothing ticks: the payment hold is the site's only
// clock (DESIGN.md). The server works out how long is left from when the last code went, and the
// page draws the island afresh for each new code. Only the button's arrival is announced.

export function ResendCode({ secondsLeft }: Readonly<{ secondsLeft: number }>) {
  const [ready, setReady] = useState(secondsLeft <= 0)

  useEffect(() => {
    if (secondsLeft <= 0) return
    const timer = setTimeout(() => setReady(true), secondsLeft * 1000)
    return () => clearTimeout(timer)
  }, [secondsLeft])

  return (
    <>
      {ready ? null : (
        <p className="text-small text-dust">You can ask for a new code in a minute.</p>
      )}
      <div aria-live="polite">
        {ready ? (
          <button type="submit" className={flushLink}>
            Send a new code
          </button>
        ) : null}
      </div>
    </>
  )
}
