import { STORE_META_DEFAULTS } from "@artisankatha/shared"

import { storeSwitchesOf, storeSwitchesProblem } from "../store-switches"

// The store's own cases: the one rule for store switches that can't be read, which the seed and
// the delivery check share. The seams are the store's metadata as Query answers it, and a logger
// that records its lines.

// No `ordering_paused`: the switches can't be read, though the holiday is a date.
const UNREADABLE = { v: 3, dispatch_holidays: "2026-10-02" }

function recordingLogger() {
  const warnings: string[] = []
  return { logger: { warn: (message: string) => void warnings.push(message) }, warnings }
}

describe("storeSwitchesOf", () => {
  it("reads switches it can read for either reader, and logs nothing", () => {
    const { logger, warnings } = recordingLogger()
    const metadata = { v: 3, ordering_paused: false, dispatch_holidays: "2026-10-02" }
    for (const reader of ["script", "request"] as const) {
      expect(storeSwitchesOf(metadata, reader, logger)).toEqual({
        v: 3,
        ordering_paused: false,
        dispatch_holidays: ["2026-10-02"],
      })
    }
    expect(warnings).toEqual([])
  })

  it("stops an operator's script on switches it can't read, or none, and names setup-store", () => {
    for (const metadata of [UNREADABLE, null, undefined]) {
      expect(() => storeSwitchesOf(metadata, "script")).toThrow(/run setup-store/)
    }
  })

  it("lets a shopper's request go on with ordering open and no holidays, and logs a fixed label", () => {
    const { logger, warnings } = recordingLogger()
    expect(storeSwitchesOf(UNREADABLE, "request", logger)).toEqual(STORE_META_DEFAULTS)
    expect(storeSwitchesOf(null, "request", logger)).toEqual(STORE_META_DEFAULTS)
    expect(warnings).toEqual(["store switches unreadable", "store switches unreadable"])
  })
})

describe("storeSwitchesProblem", () => {
  it("names the day ordering reopens and each holiday that are no dates, and where to correct them", () => {
    expect(
      storeSwitchesProblem({
        v: 3,
        ordering_paused: true,
        paused_until: "12 October",
        dispatch_holidays: "2026-11-08, 9 November",
      })
    ).toBe(
      'The store switches in the store\'s metadata are malformed (paused_until, dispatch_holidays: "9 November" is not a YYYY-MM-DD date): correct them in Admin, Settings › Store'
    )
  })

  it("finds nothing wrong with well-formed switches, or with a store that has none yet", () => {
    for (const metadata of [{ v: 3, ordering_paused: false }, {}, { note: "mine" }, null]) {
      expect(storeSwitchesProblem(metadata)).toBeNull()
    }
  })
})
