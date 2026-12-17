import { describe, expect, it } from "vitest"

import {
  HOLD_BAR,
  HOLD_WARNINGS,
  PAY_HOLD_NOTE,
  holdEnded,
  holdSecondsLeft,
  holdSentence,
} from "./payment-hold"

// The old store's checkout.test.ts cases for the payment hold's words: the deadline as a screen
// reader hears it, the seconds left on the server's clock, the bar's words, the dialog's and the two
// announcements. The dialog's first two sentences and the announcements say what the design review
// asked for: each case of a payment said once, and the time left to pay rather than a "hold".

describe("the hold's words", () => {
  // The old store's payNoteLead, without the terms: the page's agreement follows it.
  it("says before the press that Pay holds the pieces for the hold's minutes", () => {
    expect(PAY_HOLD_NOTE).toBe("When you press Pay, we hold your pieces for 10 minutes.")
  })

  it("states the hold's deadline as an IST time for a screen reader, never the count", () => {
    expect(holdSentence("2026-10-03T09:02:00.000Z")).toBe(
      "We're holding your pieces until 2:32 pm."
    )
  })

  it("counts the hold's whole seconds left on the server's clock, never below nought", () => {
    const deadline = "2026-10-03T09:02:00.000Z"
    expect(holdSecondsLeft(deadline, Date.parse("2026-10-03T08:52:00.000Z"))).toBe(600)
    expect(holdSecondsLeft(deadline, Date.parse("2026-10-03T09:01:59.400Z"))).toBe(0)
    expect(holdSecondsLeft(deadline, Date.parse("2026-10-03T09:00:00.600Z"))).toBe(119)
    expect(holdSecondsLeft(deadline, Date.parse("2026-10-03T09:05:00.000Z"))).toBe(0)
  })

  it("words the hold bar around its count: one line from 768px, two on a phone", () => {
    expect(HOLD_BAR).toEqual({
      wide: { before: "We're holding your pieces for", after: "while you pay" },
      phone: { before: "Holding your pieces for", note: "Nobody else can buy them while you pay." },
    })
  })

  it("says in the dialog that the hold ran out, that an unfinished payment charged nothing, and where a late payment's email goes", () => {
    expect(holdEnded("meera.sen@example.in")).toEqual({
      title: "Your 10 minutes are up",
      lead: "We've let your pieces go back to the stall for other shoppers. If you didn't finish paying, nothing was charged.",
      rest: "If you paid just as time ran out, you don't need to do anything. We'll email meera.sen@example.in within a few minutes.",
      note: "Trying again holds whatever's still available for another 10 minutes. Your bag is as you left it.",
    })
  })

  it("warns once at two minutes, politely, and once at twenty seconds, assertively", () => {
    expect(HOLD_WARNINGS.polite).toEqual({ atSeconds: 120, text: "2 minutes left to pay." })
    expect(HOLD_WARNINGS.assertive).toEqual({ atSeconds: 20, text: "20 seconds left to pay." })
  })
})
