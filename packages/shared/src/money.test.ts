import { describe, expect, it } from "vitest"

import { formatINR, paise } from "./money"

describe("formatINR", () => {
  it("shows whole rupees with Indian digit grouping", () => {
    expect(formatINR(paise(149900))).toBe("₹1,499")
    expect(formatINR(paise(10000000))).toBe("₹1,00,000")
  })
})

describe("paise", () => {
  it("refuses a number that isn't whole", () => {
    expect(() => paise(1499.5)).toThrow("Not a whole number of paise")
  })
})
