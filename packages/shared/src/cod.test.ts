import { describe, expect, it } from "vitest"

import { cashAllowed } from "./cod"
import { paise } from "./money"

// The limit's case of the old cod.test.ts, at the old file's path. The rest of that file comes
// with the old codBagOffer and the business record in lesson 50.
describe("cashAllowed", () => {
  it("stops at ₹5,000, which an order may reach but not pass", () => {
    expect(cashAllowed(paise(500_000))).toBe(true)
    expect(cashAllowed(paise(500_001))).toBe(false)
  })
})
