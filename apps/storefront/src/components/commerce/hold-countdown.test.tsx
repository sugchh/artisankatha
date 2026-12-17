import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { secondsUntil } from "@/lib/payment-hold"

import { HoldBar, HoldCountdown, HoldView, minutesAndSeconds } from "./hold-countdown"

// The hold countdown (04 E.4.7 items 6 and 7; 05 §7.40; WCAG 2.2.1; ADR-143),
// rendered as the server renders it and at each threshold of the clock: the
// bar counts the minutes and seconds in tabular figures, hidden from
// assistive technology, while the sentence with the clock time stays in the
// text for a screen reader, with the polite announcement at two minutes and
// the assertive one at twenty seconds; once the hold has run out, neither
// the bar nor the sentence is left, and the dialog says so (the e2e tier).
// The clock itself ticks in a browser (the e2e tier, on Playwright's clock).
//
// The old store's file. Its changes: the components read the hold's words from lib/payment-hold.ts,
// which the island imports, so no case passes them; secondsUntil lives there too, beside the
// server's count; the sentence has an id, which Pay names as its description; and the two
// announcements say the time left to pay.
vi.mock("lucide-react", () => ({
  ClockIcon: (props: ComponentProps<"svg">) => <svg {...props} />,
}))

const sentence = "We're holding your pieces until 2:32 pm."
const at = (left: number) => renderToStaticMarkup(<HoldView left={left} sentence={sentence} />)
const bar = (left: number) => renderToStaticMarkup(<HoldBar left={left} />)

describe("HoldBar", () => {
  it("counts the minutes and seconds in tabular figures, in one line's words from 768px and two lines' below", () => {
    const markup = bar(582)
    expect(markup).toMatch(/<span class="[^"]*\btabular-nums\b[^"]*">9:42<\/span>/)
    expect(markup).toContain(">We&#x27;re holding your pieces for<")
    expect(markup).toContain("> while you pay<")
    expect(markup).toContain(">Holding your pieces for<")
    expect(markup).toContain(">Nobody else can buy them while you pay.<")
  })

  // The header's pinned row sits at the bar's room, so the bar is as tall
  // as its room: 4.5rem below 768px and 3.5rem from 768px (05 §6.1, ADR-253).
  it("is as tall as the room the root keeps for it, so the pinned row meets its foot", () => {
    expect(bar(582)).toMatch(/^<div [^>]*class="(?=[^"]*\bmin-h-18\b)(?=[^"]*\bmd:min-h-14\b)/)
  })

  it("hides the whole bar, the ticking digits with it, from assistive technology", () => {
    expect(bar(582)).toMatch(/^<div data-hold-bar="true" aria-hidden="true"/)
  })
})

describe("minutesAndSeconds", () => {
  it("writes the seconds left as minutes and two-digit seconds", () => {
    expect(minutesAndSeconds(600)).toBe("10:00")
    expect(minutesAndSeconds(582)).toBe("9:42")
    expect(minutesAndSeconds(61)).toBe("1:01")
    expect(minutesAndSeconds(5)).toBe("0:05")
  })
})

describe("HoldView", () => {
  it("states the deadline as a clock time for a screen reader, with the two live regions empty, while time remains", () => {
    for (const markup of [at(600), at(121)]) {
      expect(markup).toContain('data-hold="live"')
      expect(markup).toContain(
        `<p id="hold-sentence" class="sr-only">${sentence.replace("'", "&#x27;")}</p>`
      )
      expect(markup).toMatch(/<p role="status" aria-atomic="true" class="sr-only"><\/p>/)
      expect(markup).toMatch(/<p role="alert" aria-atomic="true" class="sr-only"><\/p>/)
      // The count is the bar's, hidden from a screen reader: never here.
      expect(markup.replace("2:32 pm", "")).not.toMatch(/\d+:\d\d/)
    }
  })

  it("announces two minutes left politely, and twenty seconds assertively, keeping the sentence", () => {
    expect(at(120)).toMatch(/<p role="status"[^>]*>2 minutes left to pay\.<\/p>/)
    expect(at(120)).toMatch(/<p role="alert"[^>]*><\/p>/)
    expect(at(20)).toMatch(/<p role="status"[^>]*>2 minutes left to pay\.<\/p>/)
    expect(at(20)).toMatch(/<p role="alert"[^>]*>20 seconds left to pay\.<\/p>/)
    expect(at(20)).toContain("We&#x27;re holding your pieces until 2:32 pm.")
  })

  it("leaves neither the sentence nor an announcement once the hold has run out, nor an inline way to hold again", () => {
    const markup = at(0)
    expect(markup).toContain('data-hold="lapsed"')
    expect(markup).not.toContain("holding your pieces")
    expect(markup).toMatch(/<p role="status"[^>]*><\/p>/)
    expect(markup).toMatch(/<p role="alert"[^>]*><\/p>/)
    expect(markup).not.toContain("<button")
  })
})

describe("HoldCountdown", () => {
  it("renders the sentence on the server from the seconds the answer carried, and no bar without the page's slot", () => {
    const markup = renderToStaticMarkup(
      <HoldCountdown attempt={{ seconds_left: 582, hold: sentence }} />
    )
    expect(markup).toContain('data-hold="live"')
    expect(markup).toContain("We&#x27;re holding your pieces until 2:32 pm.")
    expect(markup).not.toContain("data-hold-bar")
  })
})

describe("secondsUntil", () => {
  it("counts whole seconds to the deadline, up to the next whole second, and stops at nought", () => {
    const deadline = Date.parse("2026-10-03T09:02:00.000Z")
    expect(secondsUntil(deadline, Date.parse("2026-10-03T09:00:00.000Z"))).toBe(120)
    expect(secondsUntil(deadline, Date.parse("2026-10-03T09:01:59.400Z"))).toBe(1)
    expect(secondsUntil(deadline, Date.parse("2026-10-03T09:02:00.000Z"))).toBe(0)
    expect(secondsUntil(deadline, Date.parse("2026-10-03T09:05:00.000Z"))).toBe(0)
  })
})
