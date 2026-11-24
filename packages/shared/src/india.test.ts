import { describe, expect, it } from "vitest"

import { INDIAN_STATES, isIndianPin, isIndianStateCode, normalizeIndianMobile } from "./india"

describe("INDIAN_STATES", () => {
  it("has 36 states and union territories, each with a code of its own", () => {
    expect(INDIAN_STATES).toHaveLength(36)
    expect(new Set(INDIAN_STATES.map((state) => state.code)).size).toBe(36)
  })

  it("lists them by name, as the form's menu shows them", () => {
    const names = INDIAN_STATES.map((state) => state.name)

    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")))
  })
})

describe("isIndianStateCode", () => {
  it("knows a code as an address keeps it", () => {
    expect(isIndianStateCode("in-wb")).toBe(true)
  })

  it.each(["IN-WB", "wb", "West Bengal", "in-zz", ""])("refuses %j", (text) => {
    expect(isIndianStateCode(text)).toBe(false)
  })
})

describe("isIndianPin", () => {
  it("takes six digits that start with 1 to 9", () => {
    expect(isIndianPin("700019")).toBe(true)
  })

  it.each(["70001", "7000190", "012345", "70001a", " 700019", ""])("refuses %j", (text) => {
    expect(isIndianPin(text)).toBe(false)
  })
})

describe("normalizeIndianMobile", () => {
  it.each(["9876543210", "98765 43210", "+91 98765-43210", "919876543210", "09876543210"])(
    "writes %j as +91 and ten digits",
    (typed) => {
      expect(normalizeIndianMobile(typed)).toBe("+919876543210")
    }
  )

  it.each(["987654321", "5876543210", "033 2345 6789", "+1 415 555 0100", ""])(
    "answers null for %j",
    (typed) => {
      expect(normalizeIndianMobile(typed)).toBeNull()
    }
  )
})
