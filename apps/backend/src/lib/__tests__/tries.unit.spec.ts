import { overrideClock } from "../clock"
import { isLastTry } from "../tries"

// The store's own (ADR 0164). Medusa doesn't tell a subscriber which try it is on, so the store
// reads it from the event's own time. That the bus really waits 127 minutes in all is the case of
// integration-tests/http/events-and-locks.spec.ts.

const PUBLISHED = new Date("2026-12-22T06:00:00.000Z")

/** Whether a run that starts at this time, by the store's clock, is the event's last try. */
function lastAt(time: string): boolean {
  const restoreClock = overrideClock(() => new Date(time))
  try {
    return isLastTry({ metadata: { published_at: PUBLISHED } })
  } finally {
    restoreClock()
  }
}

describe("an event's last try", () => {
  it("is the run that starts 127 minutes after the event was published, or later", () => {
    expect(lastAt("2026-12-22T06:00:00.000Z")).toBe(false)
    expect(lastAt("2026-12-22T08:06:59.999Z")).toBe(false)
    expect(lastAt("2026-12-22T08:07:00.000Z")).toBe(true)
    expect(lastAt("2026-12-23T06:00:00.000Z")).toBe(true)
  })

  it("is any run of an event that doesn't say when it was published", () => {
    expect(isLastTry({})).toBe(true)
    expect(isLastTry({ metadata: {} })).toBe(true)
  })
})
