import { describe, expect, it } from "vitest"

import { CRAFTS } from "../vocab/crafts"
import { skuProblem, suggestSkus } from "./sku"

// The seam is the SKU rule and its suggestion (04 K.6): the piece's prefix,
// its variants and the SKUs already taken in, a SKU for each variant that
// needs one out.

const blank = (id: string) => ({ id, sku: null })

describe("suggestSkus", () => {
  it("suggests one past the highest existing SKU with the prefix: after PATT-FAN-007 comes PATT-FAN-008", () => {
    expect(suggestSkus("PATT-FAN", [blank("variant_1")], ["PATT-FAN-007"])).toEqual([
      { variant_id: "variant_1", sku: "PATT-FAN-008" },
    ])
  })

  it("gives each variant that needs a SKU its own number, and leaves a SKU that fits alone", () => {
    const variants = [
      blank("variant_1"),
      { id: "variant_2", sku: "PATT-FAN-003" },
      { id: "variant_3", sku: "DOKRA-FAN-001" },
      { id: "variant_4", sku: "PATT-FAN-3" },
    ]
    expect(suggestSkus("PATT-FAN", variants, ["PATT-FAN-001", "PATT-FAN-003"])).toEqual([
      { variant_id: "variant_1", sku: "PATT-FAN-004" },
      { variant_id: "variant_3", sku: "PATT-FAN-005" },
      { variant_id: "variant_4", sku: "PATT-FAN-006" },
    ])
  })

  it("starts at 001 when no SKU has the prefix, whatever other prefixes and malformed SKUs hold", () => {
    const taken = ["PATT-WAL-006", "KANTHA-FAN-009", "PATT-FAN-12", "PATT-FAN-0120", "patt-fan-004"]
    expect(suggestSkus("PATT-FAN", [blank("variant_1")], taken)).toEqual([
      { variant_id: "variant_1", sku: "PATT-FAN-001" },
    ])
  })

  it("offers nothing past PATT-FAN-999, which the rule cannot number", () => {
    expect(
      suggestSkus("PATT-FAN", [blank("variant_1"), blank("variant_2")], ["PATT-FAN-998"])
    ).toEqual([{ variant_id: "variant_1", sku: "PATT-FAN-999" }])
  })
})

describe("skuProblem", () => {
  it("accepts a SKU for every craft of the registry with a three-letter item type code", () => {
    for (const craft of CRAFTS) {
      expect(skuProblem(`${craft.sku_code}-FAN-001`, `${craft.sku_code}-FAN`)).toBeNull()
    }
  })

  it("takes its segments from the craft code (3 to 10 letters) and the item type code (3 letters)", () => {
    expect(skuProblem("ABCDEFGHIJ-FAN-001", null)).toBeNull()
    expect(skuProblem("ABCDEFGHIJK-FAN-001", null)).toBe("sku_malformed")
    expect(skuProblem("AB-FAN-001", null)).toBe("sku_malformed")
    expect(skuProblem("PATT-FANS-001", null)).toBe("sku_malformed")
    expect(skuProblem("PATT-FAN-01", null)).toBe("sku_malformed")
  })
})
