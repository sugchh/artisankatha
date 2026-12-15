import { describe, expect, it } from "vitest"

import { ChangeListingValueBody } from "./listing-values"

describe("ChangeListingValueBody", () => {
  it("takes new words, tidied, or whether the value is retired, or both", () => {
    expect(ChangeListingValueBody.parse({ words: " Monsoon  batch " })).toEqual({
      words: "Monsoon batch",
    })
    expect(ChangeListingValueBody.parse({ retired: true })).toEqual({ retired: true })
  })

  it("refuses an empty change, blank words, and what a value behaves as", () => {
    for (const change of [{}, { words: " " }, { retired: true, behaves_as: "made_to_order" }]) {
      expect(ChangeListingValueBody.safeParse(change).success).toBe(false)
    }
  })
})
