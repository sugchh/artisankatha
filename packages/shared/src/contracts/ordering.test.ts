import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OrderingBody } from "./ordering"

describe("OrderingBody", () => {
  beforeEach(() => {
    // 00:30 IST on 8 October 2026, when it is still the 7th in UTC.
    vi.useFakeTimers({ now: new Date("2026-10-07T19:00:00Z"), toFake: ["Date"] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const accepts = (body: unknown) => OrderingBody.safeParse(body).success

  it("takes a pause with no day, or with a day that hasn't passed in India", () => {
    expect(accepts({ ordering_paused: true, paused_until: null })).toBe(true)
    expect(accepts({ ordering_paused: true, paused_until: "2026-10-08" })).toBe(true)
    expect(accepts({ ordering_paused: true, paused_until: "2026-10-07" })).toBe(false)
  })

  it("takes an open store with no day to keep", () => {
    expect(accepts({ ordering_paused: false })).toBe(true)
    expect(accepts({ ordering_paused: false, paused_until: "2026-10-12" })).toBe(false)
  })

  it("refuses a day that is none, a pause that names no choice, and any other switch", () => {
    expect(accepts({ ordering_paused: true, paused_until: "12 October" })).toBe(false)
    expect(accepts({ ordering_paused: true, paused_until: "2026-02-30" })).toBe(false)
    expect(accepts({ ordering_paused: true })).toBe(false)
    expect(accepts({ ordering_paused: false, dispatch_holidays: "" })).toBe(false)
  })
})
