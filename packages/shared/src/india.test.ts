import { describe, expect, it } from "vitest"

import {
  INDIAN_STATES,
  IndianPin,
  // @ts-expect-error slice 41: the craft registry and a piece's place bring the schema
  IsoStateCode,
  findIndianState,
  isIndianPin,
  isIndianStateCode,
  isIndianStateCode as isIsoStateCode,
  normalizeIndianMobile,
  normalizeIndianMobile as normalizeIndianMobileNumber,
} from "./india"

// The old store's india/index.test.ts whole, under the names this store gives the two functions,
// then the store's own cases. The state table's GST codes and slugs wait for the invoices (slice
// 64), and the state code as a schema for the craft registry and a piece's place (slice 41). One
// line of the old PIN case goes: this store's PIN rule reads the text as it is, and the address
// rule trims a typed PIN before it asks.

describe("INDIAN_STATES", () => {
  it.skip("slice 64: lists the 36 states and union territories with unique codes", () => {
    expect(INDIAN_STATES).toHaveLength(36)
    expect(new Set(INDIAN_STATES.map((s) => s.code)).size).toBe(36)
    // @ts-expect-error slice 64: the invoices bring each state's GST code
    expect(new Set(INDIAN_STATES.map((s) => s.gstCode)).size).toBe(36)
    // @ts-expect-error slice 64: as above, with each state's slug
    expect(new Set(INDIAN_STATES.map((s) => s.slug)).size).toBe(36)
  })

  it.skip("slice 64: carries West Bengal as the store's home state", () => {
    expect(findIndianState("West Bengal")).toMatchObject({
      code: "in-wb",
      gstCode: "19",
      slug: "west-bengal",
    })
  })
})

describe("findIndianState", () => {
  it("matches by ISO code in either case and with or without the country prefix", () => {
    expect(findIndianState("in-od")?.name).toBe("Odisha")
    expect(findIndianState("IN-OD")?.name).toBe("Odisha")
    expect(findIndianState("OD")?.name).toBe("Odisha")
  })

  it("matches the spellings shoppers and couriers use", () => {
    expect(findIndianState("Orissa")?.code).toBe("in-od")
    expect(findIndianState("Pondicherry")?.code).toBe("in-py")
    expect(findIndianState("NCT of Delhi")?.code).toBe("in-dl")
    expect(findIndianState("  tamil nadu ")?.code).toBe("in-tn")
    expect(findIndianState("Jammu & Kashmir")?.code).toBe("in-jk")
  })

  it("returns undefined for an unknown or empty value", () => {
    expect(findIndianState("Atlantis")).toBeUndefined()
    expect(findIndianState("   ")).toBeUndefined()
  })
})

describe("normalizeIndianMobileNumber", () => {
  it("returns E.164 for the forms people type", () => {
    expect(normalizeIndianMobileNumber("98300 12345")).toBe("+919830012345")
    expect(normalizeIndianMobileNumber("+91 98300-12345")).toBe("+919830012345")
    expect(normalizeIndianMobileNumber("09830012345")).toBe("+919830012345")
    expect(normalizeIndianMobileNumber("919830012345")).toBe("+919830012345")
  })

  it("rejects numbers that are not a ten-digit Indian mobile", () => {
    expect(normalizeIndianMobileNumber("1234567890")).toBeNull()
    expect(normalizeIndianMobileNumber("983001234")).toBeNull()
    expect(normalizeIndianMobileNumber("+44 7700 900123")).toBeNull()
  })
})

describe("isIndianPin", () => {
  it("accepts six digits whose first digit is 1 to 9", () => {
    expect(isIndianPin("700001")).toBe(true)
  })

  it("rejects a leading zero, other lengths and letters", () => {
    expect(isIndianPin("070001")).toBe(false)
    expect(isIndianPin("70001")).toBe(false)
    expect(isIndianPin("7000011")).toBe(false)
    expect(isIndianPin("70000a")).toBe(false)
  })
})

describe("IndianPin", () => {
  it("is the same rule as a schema", () => {
    expect(IndianPin.parse("700029")).toBe("700029")
    expect(IndianPin.safeParse("070029").success).toBe(false)
    expect(IndianPin.safeParse("12345").success).toBe(false)
  })
})

describe("isIsoStateCode", () => {
  it("accepts a code of the shared table as addresses store it, and nothing else", () => {
    expect(isIsoStateCode("in-wb")).toBe(true)
    expect(isIsoStateCode("in-od")).toBe(true)
    expect(isIsoStateCode("in-xx")).toBe(false)
    expect(isIsoStateCode("IN-WB")).toBe(false)
    expect(isIsoStateCode("West Bengal")).toBe(false)
    expect(isIsoStateCode(19)).toBe(false)
  })
})

describe("IsoStateCode", () => {
  it.skip("slice 41: is the same rule as a schema, naming the shared table", () => {
    expect(IsoStateCode.parse("in-wb")).toBe("in-wb")
    const refused = IsoStateCode.safeParse("wb")
    expect(refused.success).toBe(false)
    expect(refused.error?.issues[0]?.message).toBe(
      "an ISO state code from the shared table, such as in-wb"
    )
  })
})

// The store's own cases, from the checkout's address (round 1).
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

// The store's own case: GST reads the delivery state through findIndianState (ADR 0117).
describe("findIndianState", () => {
  it("finds a state by its code in any case, with or without in-", () => {
    expect(findIndianState("in-od")?.name).toBe("Odisha")
    expect(findIndianState("IN-OD")?.name).toBe("Odisha")
    expect(findIndianState("OD")?.name).toBe("Odisha")
  })

  it("finds a state by its name, however it is spaced or cased", () => {
    expect(findIndianState("West Bengal")?.code).toBe("in-wb")
    expect(findIndianState("  tamil   nadu ")?.code).toBe("in-tn")
  })

  it("finds nothing for an unknown or empty text", () => {
    expect(findIndianState("Atlantis")).toBeUndefined()
    expect(findIndianState("   ")).toBeUndefined()
  })
})
