import { describe, expect, it } from "vitest"

import { manyPieces, onlineClosedWords } from "./pay-limits"

// The limits' words in the bag and at the checkout (ADR 0174).

describe("manyPieces", () => {
  it("counts what to take out of a bag that has more than one online order can", () => {
    expect(manyPieces(10, false)).toBeNull()
    expect(manyPieces(11, false)).toEqual({
      lead: "An order paid online can have up to 10 pieces.",
      rest: "Your bag has 11, so take 1 out and order it once this one is placed.",
    })
    expect(manyPieces(14, true)?.rest).toBe(
      "Your bag has 14, so take 4 out and order them once this one is placed. Or choose cash on delivery for all 14."
    )
  })
})

describe("onlineClosedWords", () => {
  const now = new Date("2026-12-23T12:50:00.000Z")
  const closed = { reason: "payments_back_limit", opens_at: "2026-12-23T14:35:00.000Z" } as const

  it("says the bag's pieces, or else the account's limit, and nothing while paying online is open", () => {
    expect(onlineClosedWords(3, null, now)).toBeNull()
    expect(onlineClosedWords(12, null, now)).toBe(
      "An order paid online can have up to 10 pieces. Your bag has 12, so take 2 out and order them once this one is placed."
    )
    expect(onlineClosedWords(3, closed, now)).toBe(
      "We've sent 3 payments back to you in the last day. You can pay online again from 8:05 pm."
    )
    // With both, nothing taken out of the bag opens it.
    expect(onlineClosedWords(12, closed, now)).toContain("from 8:05 pm")
  })
})
