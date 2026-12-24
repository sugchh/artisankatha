import { describe, expect, it } from "vitest"

import {
  // @ts-expect-error slice 60: Razorpay's answers in paise have no schema yet
  PaiseAmount,
  formatINR,
  formatINRTakenOff,
  formatINRWithPaise,
  // @ts-expect-error slice 60: Razorpay's answers in paise have no schema yet
  isPaiseAmount,
  isWholeRupees,
  paise,
  splitPaise,
  toPaise,
  toRupees,
  type Paise,
} from "./money"

// The three worked examples of 03 §2.8 and §7.2: whole rupees, a half-rupee
// total, and a sub-paise total that rounds half-up at the one rounding point.
describe("toPaise", () => {
  it("converts whole rupees", () => {
    expect(toPaise(1499)).toBe(149900)
  })

  it("keeps paise that are present", () => {
    expect(toPaise(1349.5)).toBe(134950)
  })

  it("rounds a sub-paise amount half-up instead of throwing", () => {
    expect(toPaise(187.375)).toBe(18738)
  })

  it("does decimal-string arithmetic, so float noise never leaks in", () => {
    expect(toPaise("0.1")).toBe(10)
    expect(toPaise(0.1 + 0.2)).toBe(30)
    expect(toPaise("1499.005")).toBe(149901)
  })

  it("reads numbers that JavaScript prints in exponent notation", () => {
    expect(toPaise(1e-7)).toBe(0)
    expect(toPaise(5e-3)).toBe(1)
    expect(toPaise(-5e-3)).toBe(-1)
    // ADR 0030: no number holds ₹1.5e21 in paise exactly, so the check refuses it.
    expect(() => toPaise(1.5e21)).toThrow(RangeError)
    expect(toPaise(1.25e2)).toBe(12500)
  })

  it("refuses values that are not a decimal amount", () => {
    expect(() => toPaise(Number.NaN)).toThrow()
    expect(() => toPaise("twelve")).toThrow()
  })
})

// The store's own (ADR 0194).
describe("splitPaise", () => {
  it("adds up to the total, with what the rounding leaves on the largest", () => {
    // Three thirds of ₹100, and two halves of a paisa.
    expect(splitPaise([33.3333, 33.3333, 33.3333], paise(10_000))).toEqual([3334, 3333, 3333])
    expect(splitPaise([0.125, 874.125], paise(87_425))).toEqual([13, 87_412])
  })
})

describe("formatINR", () => {
  it("shows whole rupees with Indian digit grouping and no paise", () => {
    expect(formatINR(toPaise(1499))).toBe("₹1,499")
    expect(formatINR(toPaise(100000))).toBe("₹1,00,000")
  })

  it("shows paise only when they are non-zero", () => {
    expect(formatINR(toPaise(1349.5))).toBe("₹1,349.50")
    expect(formatINR(toPaise(187.375))).toBe("₹187.38")
  })

  it("formats zero and small amounts", () => {
    expect(formatINR(toPaise(0))).toBe("₹0")
    expect(formatINR(toPaise(5))).toBe("₹5")
    expect(formatINR(toPaise("0.05"))).toBe("₹0.05")
  })

  it("keeps the sign of a negative amount, as a credit note line does", () => {
    expect(formatINR(toPaise(-250.5))).toBe("-₹250.50")
  })
})

describe("formatINRWithPaise", () => {
  it("writes every amount with its paise, so a tax document's columns line up on the decimal point", () => {
    expect(formatINRWithPaise(toPaise(1549))).toBe("₹1,549.00")
    expect(formatINRWithPaise(toPaise(1312.71))).toBe("₹1,312.71")
    expect(formatINRWithPaise(toPaise(125000))).toBe("₹1,25,000.00")
    expect(formatINRWithPaise(toPaise(-250.5))).toBe("-₹250.50")
  })
})

describe("formatINRTakenOff", () => {
  it("writes an amount taken off a sum with the minus sign before the rupee sign, never a hyphen (05 §7.10)", () => {
    expect(formatINRTakenOff(toPaise(100))).toBe("\u2212₹100")
    expect(formatINRTakenOff(toPaise(187.37))).toBe("\u2212₹187.37")
    expect(formatINRTakenOff(toPaise(4912.63))).toBe("\u2212₹4,912.63")
  })
})

describe("formatINR guard", () => {
  it("refuses a non-integer smuggled past the brand", () => {
    expect(() => formatINR(1.5 as never)).toThrow()
  })
})

describe("toRupees", () => {
  it("turns a business-record amount into the major units Medusa stores", () => {
    expect(toRupees(9900 as Paise)).toBe(99)
    expect(toRupees(150000 as Paise)).toBe(1500)
    expect(toRupees(150050 as Paise)).toBe(1500.5)
    expect(toRupees(0 as Paise)).toBe(0)
  })

  it("refuses a non-integer smuggled past the brand", () => {
    expect(() => toRupees(99.5 as never)).toThrow()
  })
})

describe("isWholeRupees", () => {
  it("is true for a whole-rupee amount and false once paise are present", () => {
    expect(isWholeRupees(toPaise(3200))).toBe(true)
    expect(isWholeRupees(toPaise(0))).toBe(true)
    expect(isWholeRupees(toPaise("1499.50"))).toBe(false)
    expect(isWholeRupees(toPaise("0.01"))).toBe(false)
    expect(() => isWholeRupees(12.5 as Paise)).toThrow(TypeError)
  })
})

describe("PaiseAmount", () => {
  it.skip("slice 60: takes a non-negative whole number of paise and brands it", () => {
    const amount: Paise = PaiseAmount.parse(149900)
    expect(amount).toBe(149900)
    expect(PaiseAmount.parse(0)).toBe(0)
  })

  it.skip("slice 60: refuses a fraction of a paisa, a negative amount and a string", () => {
    expect(PaiseAmount.safeParse(1349.5).success).toBe(false)
    expect(PaiseAmount.safeParse(-100).success).toBe(false)
    expect(PaiseAmount.safeParse("149900").success).toBe(false)
  })
})

describe("isPaiseAmount", () => {
  it.skip("slice 60: is the same rule as a predicate, for a schema built on another zod", () => {
    expect(isPaiseAmount(149900)).toBe(true)
    expect(isPaiseAmount(1349.5)).toBe(false)
    expect(isPaiseAmount(-1)).toBe(false)
    expect(isPaiseAmount(null)).toBe(false)
  })
})

// The store's own cases. paise() makes a Paise from a number the store writes itself, and toPaise
// reads a price by its digits where a float's sum is a little off (Issue 15).
describe("paise", () => {
  it("refuses a number that isn't whole", () => {
    expect(() => paise(1499.5)).toThrow("Not a whole number of paise")
  })
})

describe("toPaise, by the digits", () => {
  it("reads ₹1.005 as 101 paise, where 1.005 * 100 gives 100.49999999999999", () => {
    expect(toPaise(1.005)).toBe(101)
  })
})
