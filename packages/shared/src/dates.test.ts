import { describe, expect, it } from "vitest"

import { formatDay, formatDayRange, formatDayWithWeekday, istDate, toISTParts } from "./dates"

// The old store's dates.test.ts, the cases for the days an order's page writes. The rest of the
// file comes with the delivery promise (slice 40), whose calendar it tests.

describe("toISTParts", () => {
  it("is 05:30 IST at 00:00 UTC, on the next day when UTC is still yesterday", () => {
    expect(toISTParts(new Date("2026-10-01T00:00:00Z"))).toEqual({
      year: 2026,
      month: 10,
      day: 1,
      hour: 5,
      minute: 30,
    })
    expect(toISTParts(new Date("2026-09-30T20:00:00Z"))).toEqual({
      year: 2026,
      month: 10,
      day: 1,
      hour: 1,
      minute: 30,
    })
  })

  it("uses a 24-hour clock", () => {
    expect(toISTParts(new Date("2026-10-01T08:29:00Z")).hour).toBe(13)
    expect(toISTParts(new Date("2026-10-01T08:30:00Z")).hour).toBe(14)
  })
})

describe("istDate", () => {
  it("is the IST calendar date, zero-padded, across 00:00 UTC", () => {
    expect(istDate(new Date("2026-09-30T20:00:00Z"))).toBe("2026-10-01")
    expect(istDate(new Date("2026-10-01T18:29:59Z"))).toBe("2026-10-01")
    expect(istDate(new Date("2026-10-01T18:30:00Z"))).toBe("2026-10-02")
  })
})

describe("formatDay", () => {
  it("writes the day and the month in words, joined by a non-breaking space", () => {
    expect(formatDay("2026-09-25")).toBe("25 September")
    expect(formatDay("2026-01-03")).toBe("3 January")
    expect(formatDay("2026-12-31")).toBe("31 December")
  })
})

describe("formatDayWithWeekday", () => {
  it("writes the weekday before the day and the month, for a delivery date in words", () => {
    expect(formatDayWithWeekday("2026-10-02")).toBe("Friday 2\u{a0}October")
    expect(formatDayWithWeekday("2026-09-29")).toBe("Tuesday 29\u{a0}September")
  })
})

describe("formatDayRange", () => {
  it("writes a range of days with 'to', the month once when both share it", () => {
    expect(formatDayRange("2026-10-10", "2026-10-12")).toBe("10 to 12\u{a0}October")
    expect(formatDayRange("2026-10-30", "2026-11-02")).toBe("30\u{a0}October to 2\u{a0}November")
    expect(formatDayRange("2026-10-10", "2026-10-10")).toBe("10\u{a0}October")
  })
})
