import { describe, expect, it } from "vitest"

import {
  // @ts-expect-error slice 46: the policy pages and Help write the dispatch week
  DISPATCH_WEEK,
  // @ts-expect-error slice 58: the payment hold's deadline brings the clock
  IST_TIME_ZONE,
  addCalendarDays,
  addDispatchDays,
  calendarDaysBetween,
  deliveryPromise,
  formatDay,
  formatDayWithWeekday,
  // @ts-expect-error slice 63: the order emails write a window with weekdays
  formatWindowWithWeekdays,
  // @ts-expect-error slice 65: Admin's order operations write a full date
  formatFullDate,
  // @ts-expect-error slice 64: the invoice's declaration states a month
  formatMonthAndYear,
  formatShortDay,
  deliveryWindowSentence,
  formatDayRange,
  // @ts-expect-error slice 64: the invoices are numbered by financial year
  financialYear,
  // @ts-expect-error slice 46: the policy pages read an IST time
  fromISTParts,
  // @ts-expect-error slice 65: Admin's order operations write a clock time
  formatISTClock,
  // @ts-expect-error slice 46: the policy pages write a time as people say it
  formatISTTime,
  isDispatchDay,
  istDate,
  // @ts-expect-error slice 64: a tax document's month
  istMonth,
  // @ts-expect-error slice 58: as above
  systemClock,
  toISTParts,
  type DeliveryPromiseInput,
} from "./dates"

// The old store's dates.test.ts whole. The delivery promise brings its calendar: the dispatch days
// and the promise, and the promise in words for the checkout. The cases for the rest of the old
// file wait for the slices that use it: the policy pages (46), the payment hold's clock (58), the
// order emails (63), the invoices (64) and Admin's order operations (65).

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

describe("systemClock", () => {
  it.skip("slice 58: is Asia/Kolkata and reads the current time", () => {
    expect(IST_TIME_ZONE).toBe("Asia/Kolkata")
    const before = Date.now()
    const now = systemClock().getTime()
    expect(now).toBeGreaterThanOrEqual(before)
    expect(now).toBeLessThanOrEqual(Date.now())
  })
})

describe("istDate", () => {
  it("is the IST calendar date, zero-padded, across 00:00 UTC", () => {
    expect(istDate(new Date("2026-09-30T20:00:00Z"))).toBe("2026-10-01")
    expect(istDate(new Date("2026-10-01T18:29:59Z"))).toBe("2026-10-01")
    expect(istDate(new Date("2026-10-01T18:30:00Z"))).toBe("2026-10-02")
  })
})

describe("istMonth", () => {
  it.skip("slice 64: is the IST calendar month, which turns at 18:30 UTC on the month's last day", () => {
    expect(istMonth(new Date("2026-10-31T18:29:59Z"))).toBe("2026-10")
    expect(istMonth(new Date("2026-10-31T18:30:00Z"))).toBe("2026-11")
    expect(istMonth(new Date("2026-12-31T19:00:00Z"))).toBe("2027-01")
  })
})

describe("financialYear", () => {
  it.skip("slice 64: runs from 1 April to 31 March in IST, written with two-digit years", () => {
    expect(financialYear(new Date("2026-10-06T06:00:00Z"))).toBe("26-27")
    expect(financialYear(new Date("2027-01-15T06:00:00Z"))).toBe("26-27")
    expect(financialYear(new Date("2026-03-15T06:00:00Z"))).toBe("25-26")
  })

  it.skip("slice 64: turns at 00:00 IST on 1 April, which is 18:30 UTC on 31 March", () => {
    expect(financialYear(new Date("2027-03-31T18:29:59Z"))).toBe("26-27")
    expect(financialYear(new Date("2027-03-31T18:30:00Z"))).toBe("27-28")
  })

  it.skip("slice 64: wraps the century: 2099-2100 is 99-00", () => {
    expect(financialYear(new Date("2099-06-01T06:00:00Z"))).toBe("99-00")
  })
})

describe("addCalendarDays", () => {
  it("counts every day, across a month end and a leap day", () => {
    expect(addCalendarDays("2026-10-03", 1)).toBe("2026-10-04")
    expect(addCalendarDays("2026-02-28", 1)).toBe("2026-03-01")
    expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29")
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addCalendarDays("2026-10-03", 0)).toBe("2026-10-03")
  })
})

describe("isDispatchDay", () => {
  it("is Monday to Saturday, minus the store holidays", () => {
    expect(isDispatchDay("2026-10-03", [])).toBe(true)
    expect(isDispatchDay("2026-10-04", [])).toBe(false)
    expect(isDispatchDay("2026-10-05", [])).toBe(true)
    expect(isDispatchDay("2026-10-02", ["2026-10-02"])).toBe(false)
  })
})

describe("DISPATCH_WEEK", () => {
  it.skip("slice 46: names the first and last of the week's days isDispatchDay accepts, as the policies write it", () => {
    const week = ["2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09"]
    const days = [...week, "2026-10-10", "2026-10-11"].filter((date) => isDispatchDay(date, []))
    const name = (date: string) =>
      new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
        weekday: "long",
        timeZone: "UTC",
      })
    expect(DISPATCH_WEEK).toBe(`${name(days[0] ?? "")} to ${name(days.at(-1) ?? "")}`)
    expect(DISPATCH_WEEK).toBe("Monday to Saturday")
  })
})

describe("addDispatchDays", () => {
  it("skips Sundays and holidays and counts only the days it lands on", () => {
    expect(addDispatchDays("2026-10-03", 1, [])).toBe("2026-10-05")
    expect(addDispatchDays("2026-10-04", 1, [])).toBe("2026-10-05")
    expect(addDispatchDays("2026-10-01", 2, ["2026-10-02"])).toBe("2026-10-05")
    expect(addDispatchDays("2026-10-01", 1, ["2026-10-02", "2026-10-03"])).toBe("2026-10-05")
    expect(addDispatchDays("2026-10-03", 0, [])).toBe("2026-10-03")
  })
})

describe("calendarDaysBetween", () => {
  it("counts the calendar days from one date to another, negative when the second is earlier", () => {
    expect(calendarDaysBetween("2026-09-25", "2026-09-28")).toBe(3)
    expect(calendarDaysBetween("2026-09-28", "2026-09-28")).toBe(0)
    expect(calendarDaysBetween("2026-09-28", "2026-09-25")).toBe(-3)
    expect(calendarDaysBetween("2026-02-28", "2026-03-01")).toBe(1)
    expect(calendarDaysBetween("2026-08-14", "2026-09-28")).toBe(45)
  })
})

describe("formatShortDay", () => {
  it("writes the day and en-IN's short month, joined by a non-breaking space", () => {
    expect(formatShortDay("2026-10-02")).toBe("2 Oct")
    expect(formatShortDay("2026-01-31")).toBe("31 Jan")
    // en-IN shortens September to four letters, as Indian English writes it.
    expect(formatShortDay("2026-09-25")).toBe("25 Sept")
  })
})

describe("formatDay", () => {
  it("writes the day and the month in words, joined by a non-breaking space", () => {
    expect(formatDay("2026-09-25")).toBe("25 September")
    expect(formatDay("2026-01-03")).toBe("3 January")
    expect(formatDay("2026-12-31")).toBe("31 December")
  })
})

// A ready-to-ship piece (dispatch within 2 dispatch days), a courier estimate
// of 3 to 5 days and the festive buffer of 2 days. Thursday 1 October 2026;
// Sunday 4 October.
const base: DeliveryPromiseInput = {
  now: new Date("2026-10-01T04:30:00Z"), // 10:00 IST
  cutoffHourIst: 14,
  dispatchDaysMax: 2,
  etd: { minDays: 3, maxDays: 5 },
  festiveBufferDays: 2,
  holidays: [],
}

describe("deliveryPromise", () => {
  it("counts from today before the cut-off and gives the window from the dispatch date", () => {
    expect(deliveryPromise(base)).toEqual({
      dispatch_by: "2026-10-03",
      window_start: "2026-10-06",
      window_end: "2026-10-10",
    })
  })

  it("honours the cut-off hour to the minute: 13:59 IST counts from today, 14:00 from the next dispatch day", () => {
    expect(deliveryPromise({ ...base, now: new Date("2026-10-01T08:29:59Z") }).dispatch_by).toBe(
      "2026-10-03"
    )
    expect(deliveryPromise({ ...base, now: new Date("2026-10-01T08:30:00Z") }).dispatch_by).toBe(
      "2026-10-05"
    )
  })

  it("treats a cut-off hour of 0 as no same-day dispatch, so the promise counts from the next dispatch day", () => {
    // Monday 5 October, 10:00 IST: the next dispatch day is Tuesday.
    const monday = { ...base, now: new Date("2026-10-05T04:30:00Z"), cutoffHourIst: 0 }
    expect(deliveryPromise({ ...monday, dispatchDaysMax: 1 }).dispatch_by).toBe("2026-10-07")
    expect(deliveryPromise(monday).dispatch_by).toBe("2026-10-08")
  })

  it("reads today in IST, not UTC, across 00:00 UTC", () => {
    // 19:00 UTC on 1 October is 00:30 IST on 2 October: with no same-day
    // dispatch the promise counts from 3 October, not from 2 October.
    expect(
      deliveryPromise({ ...base, now: new Date("2026-10-01T19:00:00Z"), cutoffHourIst: 0 })
        .dispatch_by
    ).toBe("2026-10-06")
    expect(
      deliveryPromise({ ...base, now: new Date("2026-10-01T18:00:00Z"), cutoffHourIst: 0 })
        .dispatch_by
    ).toBe("2026-10-05")
  })

  it("never counts from a Sunday, even before the cut-off", () => {
    expect(deliveryPromise({ ...base, now: new Date("2026-10-04T04:30:00Z") }).dispatch_by).toBe(
      "2026-10-07"
    )
  })

  it("skips the store's holidays, today included", () => {
    expect(deliveryPromise({ ...base, holidays: ["2026-10-02"] }).dispatch_by).toBe("2026-10-05")
    expect(
      deliveryPromise({ ...base, now: new Date("2026-10-02T04:30:00Z"), holidays: ["2026-10-02"] })
        .dispatch_by
    ).toBe("2026-10-06")
  })

  it("counts the delivery window in calendar days, Sundays included, plus the festive buffer at the end", () => {
    expect(
      deliveryPromise({
        ...base,
        now: new Date("2026-10-03T04:30:00Z"),
        dispatchDaysMax: 0,
        etd: { minDays: 1, maxDays: 1 },
        festiveBufferDays: 0,
      })
    ).toEqual({
      dispatch_by: "2026-10-03",
      window_start: "2026-10-04",
      window_end: "2026-10-04",
    })
  })
})

describe("formatDayWithWeekday", () => {
  it("writes the weekday before the day and the month, for a delivery date in words", () => {
    expect(formatDayWithWeekday("2026-10-02")).toBe("Friday 2\u{a0}October")
    expect(formatDayWithWeekday("2026-09-29")).toBe("Tuesday 29\u{a0}September")
  })
})

describe("formatFullDate", () => {
  it.skip("slice 65: writes the day, the month and the year, the day and the month joined by a non-breaking space", () => {
    expect(formatFullDate("2026-09-28")).toBe("28\u{a0}September 2026")
    expect(formatFullDate("2025-01-03")).toBe("3\u{a0}January 2025")
  })
})

describe("formatMonthAndYear", () => {
  it.skip("slice 64: writes the month and the year of a date, as the declaration page states the month of packing", () => {
    expect(formatMonthAndYear("2026-10-01")).toBe("October 2026")
    expect(formatMonthAndYear("2027-03-31")).toBe("March 2027")
  })
})

describe("formatISTClock", () => {
  it.skip("slice 65: writes an instant as the operator reads it in IST, on a 24-hour clock", () => {
    expect(formatISTClock(new Date("2026-10-03T09:02:00.000Z"))).toBe("14:32")
    expect(formatISTClock(new Date("2026-10-03T18:40:00.000Z"))).toBe("00:10")
  })
})

describe("formatISTTime", () => {
  it.skip("slice 46: writes an instant as a shopper reads a time in IST, as people say it: 2:32 pm, 12:10 am", () => {
    expect(formatISTTime(new Date("2026-10-03T09:02:00.000Z"))).toBe("2:32 pm")
    expect(formatISTTime(new Date("2026-10-03T18:40:00.000Z"))).toBe("12:10 am")
    expect(formatISTTime(new Date("2026-10-03T06:35:00.000Z"))).toBe("12:05 pm")
  })

  it.skip("slice 46: leaves out the minutes on the hour, as 8 am to 8 pm is written", () => {
    expect(formatISTTime(new Date("2026-10-03T02:30:00.000Z"))).toBe("8 am")
    expect(formatISTTime(new Date("2026-10-03T14:30:59.000Z"))).toBe("8 pm")
  })
})

describe("formatDayRange", () => {
  it("writes a range of days with 'to', the month once when both share it", () => {
    expect(formatDayRange("2026-10-10", "2026-10-12")).toBe("10 to 12\u{a0}October")
    expect(formatDayRange("2026-10-30", "2026-11-02")).toBe("30\u{a0}October to 2\u{a0}November")
    expect(formatDayRange("2026-10-10", "2026-10-10")).toBe("10\u{a0}October")
  })
})

describe("deliveryWindowSentence", () => {
  it("says when the order leaves and the days it reaches you, or that the date follows", () => {
    expect(
      deliveryWindowSentence({
        dispatch_by: "2026-10-05",
        window_start: "2026-10-07",
        window_end: "2026-10-11",
      })
    ).toBe("Your order leaves by Monday 5\u{a0}October and reaches you 7 to 11\u{a0}October.")
    expect(deliveryWindowSentence(null)).toBe(
      "We'll email you the delivery date once your order is packed."
    )
  })
})

describe("fromISTParts", () => {
  it.skip("slice 46: reads an IST wall-clock time as its instant, five and a half hours ahead of UTC", () => {
    expect(
      fromISTParts({ year: 2026, month: 10, day: 7, hour: 14, minute: 5, second: 9 })?.toISOString()
    ).toBe("2026-10-07T08:35:09.000Z")
    expect(
      fromISTParts({ year: 2026, month: 10, day: 1, hour: 5, minute: 30, second: 0 })?.toISOString()
    ).toBe("2026-10-01T00:00:00.000Z")
  })

  it.skip("slice 46: answers null for a time the calendar does not have", () => {
    for (const parts of [
      { year: 2026, month: 2, day: 31, hour: 10, minute: 0, second: 0 },
      { year: 2026, month: 13, day: 7, hour: 10, minute: 0, second: 0 },
      { year: 2026, month: 10, day: 7, hour: 24, minute: 0, second: 0 },
      { year: 2026, month: 10, day: 7, hour: 10, minute: 60, second: 0 },
    ]) {
      expect(fromISTParts(parts)).toBeNull()
    }
  })
})

describe("formatWindowWithWeekdays", () => {
  it.skip("slice 63: writes a window as 'between' two days with their weekdays, the month once when both share it, or 'on' one day", () => {
    expect(formatWindowWithWeekdays("2026-10-24", "2026-10-27")).toBe(
      "between Saturday 24 and Tuesday 27\u{a0}October"
    )
    expect(formatWindowWithWeekdays("2026-10-30", "2026-11-02")).toBe(
      "between Friday 30\u{a0}October and Monday 2\u{a0}November"
    )
    expect(formatWindowWithWeekdays("2026-10-24", "2026-10-24")).toBe("on Saturday 24\u{a0}October")
  })
})
