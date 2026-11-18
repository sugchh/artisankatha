import { describe, expect, it } from "vitest"

import { formatINR, paise, toPaise } from "./money"

describe("formatINR", () => {
  it("shows whole rupees with Indian digit grouping", () => {
    expect(formatINR(paise(149900))).toBe("₹1,499")
    expect(formatINR(paise(10000000))).toBe("₹1,00,000")
  })
})

it("shows paise only when there are some", () => {
  expect(formatINR(paise(134950))).toBe("₹1,349.50")
  expect(formatINR(paise(5))).toBe("₹0.05")
})

it("puts the minus before the rupee sign", () => {
  expect(formatINR(paise(-25050))).toBe("-₹250.50")
  expect(formatINR(paise(-250))).toBe("-₹2.50")
})

describe("paise", () => {
  it("refuses a number that isn't whole", () => {
    expect(() => paise(1499.5)).toThrow("Not a whole number of paise")
  })
})

describe("toPaise", () => {
  it("turns a rupee amount into paise", () => {
    expect(toPaise(1499)).toBe(149900)
  })

  it("gives whole paise for an amount with a fraction", () => {
    expect(toPaise(19.99)).toBe(1999)
  })
})
