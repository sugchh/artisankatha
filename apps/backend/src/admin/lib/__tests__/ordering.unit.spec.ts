import { dayProblem } from "../ordering"

// What the Ordering panel says (ADR 0126). The route's own test holds what it refuses.

const TODAY = "2026-10-07"

describe("the Ordering panel", () => {
  it("stops on a day that has passed, and on no other", () => {
    expect(dayProblem("2026-10-06", TODAY)).toBe(
      "That day has passed. Choose a later one, or clear it."
    )
    expect(dayProblem(TODAY, TODAY)).toBeUndefined()
    expect(dayProblem("", TODAY)).toBeUndefined()
  })
})
