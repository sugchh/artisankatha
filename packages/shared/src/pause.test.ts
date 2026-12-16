import { describe, expect, it } from "vitest"

import { pauseNotice } from "./pause"

// The pause notice's cases of the old store's copy.test.ts: one sentence from the store switches,
// the day in full with its weekday, the day and the month kept on one line.
describe("pauseNotice", () => {
  const TODAY = "2026-10-07"

  it("says until when checkout is paused while the date is to come", () => {
    expect(pauseNotice({ ordering_paused: true, paused_until: "2026-10-12" }, TODAY)).toBe(
      "Checkout is paused until Monday 12 October."
    )
    expect(pauseNotice({ ordering_paused: true, paused_until: TODAY }, TODAY)).toBe(
      "Checkout is paused until Wednesday 7 October."
    )
  })

  it("says checkout is paused for now with no date, or one already past", () => {
    expect(pauseNotice({ ordering_paused: true, paused_until: null }, TODAY)).toBe(
      "Checkout is paused for now."
    )
    expect(pauseNotice({ ordering_paused: true, paused_until: "2026-10-06" }, TODAY)).toBe(
      "Checkout is paused for now."
    )
  })

  it("writes nothing while ordering is open, whatever date is set", () => {
    expect(pauseNotice({ ordering_paused: false, paused_until: "2026-10-12" }, TODAY)).toBeNull()
    expect(pauseNotice({ ordering_paused: false, paused_until: null }, TODAY)).toBeNull()
  })
})
