import { reportOf, sinceOf } from "../compare-razorpay"

// The operator gives the moment that the database is of, as they read it: a rewind's in India's time,
// or a dump's from its name, which is in UTC. Anything else is refused with how to run the script,
// before Razorpay is asked for anything.

const NOW = new Date("2026-12-23T08:30:00.000Z")
const since = (...given: string[]) => sinceOf(given, NOW).toISOString()

describe("sinceOf", () => {
  it("takes a moment in India's time, and one as a dump's name writes it", () => {
    expect(since("--since", "2026-12-23 02:30")).toBe("2026-12-22T21:00:00.000Z")
    expect(since("--since", "2026-12-22T210004Z")).toBe("2026-12-22T21:00:04.000Z")
  })

  it("refuses a day alone, a day or an hour that isn't one, a moment to come, and any other word", () => {
    for (const given of [
      [],
      ["2026-12-23 02:30"],
      ["--since"],
      ["--since", "2026-12-23"],
      ["--since", "2026-02-31 02:30"],
      ["--since", "2026-12-23 24:30"],
      ["--since", "2026-13-22T210004Z"],
      ["--since", "2026-12-23 14:01"],
      ["--since", "yesterday 15:16"],
      ["--since", "2026-12-23 02:30", "--all"],
    ]) {
      expect(() => since(...given)).toThrow(/^compare-razorpay takes the moment the database is of/)
    }
  })
})

describe("reportOf", () => {
  it("says from when it looked, in India's time, an hour before the moment, and that nothing was changed", () => {
    expect(reportOf(new Date("2026-12-22T21:00:00.000Z"), [], [])).toEqual([
      "compare-razorpay: Razorpay's payments and refunds since 2026-12-23 01:30 in India, an hour before the moment you gave: 0 payments read",
      "The store and Razorpay agree.",
      "compare-razorpay: only read, nothing was changed",
    ])
  })
})
