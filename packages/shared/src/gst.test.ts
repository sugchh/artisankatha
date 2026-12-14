import { describe, expect, it } from "vitest"

import {
  // @ts-expect-error slice 64 brings the e-way bill's threshold
  EWAY_BILL_THRESHOLD_PAISE,
  GST_RATE_CLASSES,
  SUPPLY_TYPES,
  // @ts-expect-error slice 64 brings the e-way bill's threshold
  needsEwayBill,
  gstRateBp,
  gstTaxLines,
  percentFromRateBp,
  // @ts-expect-error slice 64 brings the invoice's arithmetic
  rateAndSupplyOf,
  // @ts-expect-error slice 64 brings the invoice's arithmetic
  rateBpFromPercent,
  shippingGstRateBp,
  // @ts-expect-error slice 64 brings the invoice's arithmetic
  splitGstPaise,
  supplyTypeOf,
  type RateBp,
} from "./gst"
import { toPaise, type Paise } from "./money"

// The old store's gst.test.ts (ADR 0117). The rates the table holds are the 56th GST Council's
// from 22 September 2025: 5% and 18%, no 12% class, and imitation jewellery's 3%, which those
// changes left alone. The cases of an invoice line's paise, of reading Medusa's tax lines back and
// of the e-way bill wait for the invoices (slice 64), which bring that arithmetic.
const ON_SALE = new Date("2026-10-01T06:30:00Z")
const bp = (value: number) => value as RateBp

describe("GST_RATE_CLASSES", () => {
  it("names the four classes a piece can carry, and no flat_12", () => {
    expect([...GST_RATE_CLASSES].sort()).toEqual([
      "apparel_threshold",
      "flat_18",
      "flat_3",
      "flat_5",
    ])
    expect(GST_RATE_CLASSES).not.toContain("flat_12")
  })
})

describe("gstRateBp", () => {
  it("resolves the flat classes to basis points", () => {
    expect(gstRateBp("flat_3", toPaise(1299), ON_SALE)).toBe(300)
    expect(gstRateBp("flat_5", toPaise(1499), ON_SALE)).toBe(500)
    expect(gstRateBp("flat_18", toPaise(1499), ON_SALE)).toBe(1800)
  })

  it("applies a row from the IST start of its effective date", () => {
    // 22 September 2025 begins at 18:30 UTC on the 21st in IST.
    expect(gstRateBp("flat_3", toPaise(100), new Date("2025-09-21T18:30:00Z"))).toBe(300)
    expect(gstRateBp("flat_5", toPaise(100), new Date("2025-09-21T18:30:00Z"))).toBe(500)
  })

  it("refuses a date before the first row, because the store never sold then", () => {
    expect(() => gstRateBp("flat_5", toPaise(100), new Date("2025-09-21T18:29:59Z"))).toThrow(
      /no gst rate/i
    )
  })
})

describe("gstRateBp for apparel_threshold", () => {
  // The apparel rule: the per-piece taxable value after discount at 5%
  // (price / 1.05) at most ₹2,500 means 5%, else 18%. At 5%, ₹2,625 is
  // exactly ₹2,500 taxable, so the edges sit either side of it.
  it("is 5% when the taxable value at 5% is at most ₹2,500", () => {
    expect(gstRateBp("apparel_threshold", toPaise(2624), ON_SALE)).toBe(500)
    expect(gstRateBp("apparel_threshold", toPaise(2625), ON_SALE)).toBe(500)
  })

  it("is 18% once the taxable value at 5% passes ₹2,500", () => {
    expect(gstRateBp("apparel_threshold", toPaise(2626), ON_SALE)).toBe(1800)
  })

  it("stays 18% where the taxable value at 18% also passes ₹2,500, so the two readings agree", () => {
    // ₹2,951 / 1.18 is ₹2,500.85: above the threshold whichever rate is used
    // to back-calculate, unlike ₹2,626 (₹2,225.42 at 18%).
    expect(gstRateBp("apparel_threshold", toPaise(2951), ON_SALE)).toBe(1800)
  })

  it("judges the per-piece price, after the discount, that the caller passes", () => {
    // A ₹3,000 stole with a 15% promotion is ₹2,550 a piece: ₹2,428.57 at 5%.
    expect(gstRateBp("apparel_threshold", toPaise("2550"), ON_SALE)).toBe(500)
  })
})

describe("supplyTypeOf", () => {
  it("is intra-state when the place of supply is the stock location's state, however spelt", () => {
    expect(supplyTypeOf("in-wb", "in-wb")).toBe("intra_state")
    expect(supplyTypeOf("IN-WB", "in-wb")).toBe("intra_state")
    expect(supplyTypeOf("West Bengal", "in-wb")).toBe("intra_state")
  })

  it("is inter-state for delivery to any other state", () => {
    expect(supplyTypeOf("in-od", "in-wb")).toBe("inter_state")
    expect(supplyTypeOf("Maharashtra", "in-wb")).toBe("inter_state")
  })

  it("refuses a state it cannot place, rather than guessing IGST", () => {
    expect(() => supplyTypeOf("Atlantis", "in-wb")).toThrow(/unknown indian state/i)
    expect(() => supplyTypeOf("in-wb", "")).toThrow(/unknown indian state/i)
  })
})

describe("gstTaxLines", () => {
  it("splits an intra-state supply into CGST and SGST at half the rate each", () => {
    expect(gstTaxLines(bp(500), "intra_state")).toEqual([
      { code: "CGST", rate_bp: 250 },
      { code: "SGST", rate_bp: 250 },
    ])
    expect(gstTaxLines(bp(1800), "intra_state")).toEqual([
      { code: "CGST", rate_bp: 900 },
      { code: "SGST", rate_bp: 900 },
    ])
  })

  it("splits imitation jewellery's 3% into CGST and SGST at 1.5% each", () => {
    expect(gstTaxLines(bp(300), "intra_state")).toEqual([
      { code: "CGST", rate_bp: 150 },
      { code: "SGST", rate_bp: 150 },
    ])
  })

  it("charges an inter-state supply as one IGST line at the full rate", () => {
    expect(gstTaxLines(bp(300), "inter_state")).toEqual([{ code: "IGST", rate_bp: 300 }])
    expect(gstTaxLines(bp(500), "inter_state")).toEqual([{ code: "IGST", rate_bp: 500 }])
    expect(gstTaxLines(bp(1800), "inter_state")).toEqual([{ code: "IGST", rate_bp: 1800 }])
  })
})

describe("shippingGstRateBp", () => {
  // Shipping follows the goods as a composite supply: it takes the highest
  // rate among the pieces in the order.
  it("is the highest rate among the pieces", () => {
    expect(shippingGstRateBp([bp(500), bp(1800), bp(500)])).toBe(1800)
    expect(shippingGstRateBp([bp(300), bp(500)])).toBe(500)
    expect(shippingGstRateBp([bp(500)])).toBe(500)
    expect(shippingGstRateBp([bp(300)])).toBe(300)
  })

  it("is nothing when there are no pieces to follow", () => {
    expect(shippingGstRateBp([])).toBe(0)
  })
})

describe("splitGstPaise", () => {
  it.skip("slice 64: rounds a ₹1,499 piece at 5% under a 12.5% promotion as 04 C.8 says", () => {
    // ₹1,499 less 12.5% is ₹1,311.625, charged as 131163 paise (toPaise rounds
    // half up once); the taxable value inside it at 5% is 124917.14, so the
    // tax is 6246 paise, split evenly.
    expect(splitGstPaise(toPaise("1311.625"), bp(500), "intra_state")).toEqual({
      taxable_paise: 124917,
      tax_paise: 6246,
      cgst_paise: 3123,
      sgst_paise: 3123,
      igst_paise: 0,
    })
  })

  it.skip("slice 64: splits a ₹1,299 jewellery set at 3% into 1.5% CGST and 1.5% SGST", () => {
    // ₹1,299 / 1.03 is ₹1,261.165, so ₹1,261.17 taxable and ₹37.83 tax, which
    // does not halve: SGST takes the odd paisa.
    expect(splitGstPaise(toPaise(1299), bp(300), "intra_state")).toEqual({
      taxable_paise: 126117,
      tax_paise: 3783,
      cgst_paise: 1891,
      sgst_paise: 1892,
      igst_paise: 0,
    })
    expect(splitGstPaise(toPaise(1299), bp(300), "inter_state")).toEqual({
      taxable_paise: 126117,
      tax_paise: 3783,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: 3783,
    })
  })

  it.skip("slice 64: puts the whole tax on IGST across a state line", () => {
    expect(splitGstPaise(toPaise("1311.625"), bp(500), "inter_state")).toEqual({
      taxable_paise: 124917,
      tax_paise: 6246,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: 6246,
    })
  })

  it.skip("slice 64: gives SGST the odd paisa when the tax does not halve", () => {
    expect(splitGstPaise(toPaise("1.05"), bp(500), "intra_state")).toMatchObject({
      taxable_paise: 100,
      tax_paise: 5,
      cgst_paise: 2,
      sgst_paise: 3,
    })
    // ₹2,951 at 18%: ₹2,500.85 taxable, ₹450.15 tax.
    expect(splitGstPaise(toPaise(2951), bp(1800), "intra_state")).toMatchObject({
      taxable_paise: 250085,
      tax_paise: 45015,
      cgst_paise: 22507,
      sgst_paise: 22508,
    })
  })

  it.skip("slice 64: carries a zero-rated line through untouched", () => {
    expect(splitGstPaise(toPaise(80), bp(0), "inter_state")).toEqual({
      taxable_paise: 8000,
      tax_paise: 0,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: 0,
    })
  })

  it.skip("slice 64: refuses an amount that is not whole, non-negative paise", () => {
    expect(() => splitGstPaise(131162.5 as never, bp(500), "intra_state")).toThrow(/paise/)
    expect(() => splitGstPaise(-100 as never, bp(500), "intra_state")).toThrow(/negative paise/)
  })

  it.skip("slice 64: sums exactly for any line total, rate and supply type", () => {
    // A seeded generator keeps the run reproducible without a new dependency.
    let seed = 20260926
    const next = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % max
    }
    for (let i = 0; i < 500; i += 1) {
      const total = next(100_000_000) as Paise
      const rate = bp([0, 300, 500, 1800][next(4)] ?? 0)
      const supply = next(2) === 0 ? "intra_state" : "inter_state"
      const split = splitGstPaise(total, rate, supply)
      expect(split.taxable_paise + split.tax_paise).toBe(total)
      expect(split.taxable_paise).toBeGreaterThanOrEqual(0)
      expect(split.cgst_paise + split.sgst_paise + split.igst_paise).toBe(split.tax_paise)
      if (supply === "intra_state") {
        expect(split.igst_paise).toBe(0)
        expect(split.sgst_paise - split.cgst_paise).toBeGreaterThanOrEqual(0)
        expect(split.sgst_paise - split.cgst_paise).toBeLessThanOrEqual(1)
      } else {
        expect(split.cgst_paise).toBe(0)
        expect(split.sgst_paise).toBe(0)
      }
    }
  })
})

describe("rateBpFromPercent and percentFromRateBp", () => {
  it.skip("slice 64: reads Medusa's percentage as basis points and writes it back, exactly for every half rate", () => {
    expect(rateBpFromPercent(2.5)).toBe(250)
    expect(rateBpFromPercent(9)).toBe(900)
    expect(rateBpFromPercent(18)).toBe(1800)
    expect(percentFromRateBp(bp(250))).toBe(2.5)
    expect(percentFromRateBp(bp(1800))).toBe(18)
  })

  it.skip("slice 64: lands a percentage carrying float noise on its basis points", () => {
    expect(rateBpFromPercent(0.1 + 0.2)).toBe(30)
  })
})

describe("rateAndSupplyOf", () => {
  it.skip("slice 64: reads back the rate and the supply type every pair of tax lines was written with", () => {
    for (const rate of [bp(300), bp(500), bp(1800)]) {
      for (const supply of SUPPLY_TYPES) {
        expect(rateAndSupplyOf(gstTaxLines(rate, supply))).toEqual({ rate_bp: rate, supply })
      }
    }
  })

  it.skip("slice 64: refuses tax lines no GST supply has: none, both kinds, unequal halves or an unknown code", () => {
    const line = (code: string, rate: number) => ({ code, rate_bp: bp(rate) })
    expect(() => rateAndSupplyOf([])).toThrow(RangeError)
    expect(() =>
      rateAndSupplyOf([line("CGST", 250), line("SGST", 250), line("IGST", 500)])
    ).toThrow(RangeError)
    expect(() => rateAndSupplyOf([line("CGST", 250), line("SGST", 900)])).toThrow(RangeError)
    expect(() => rateAndSupplyOf([line("VAT", 500)])).toThrow(RangeError)
  })
})

describe("needsEwayBill", () => {
  it.skip("slice 64: stops a consignment of ₹50,000 or more, and lets one paisa less through", () => {
    expect(EWAY_BILL_THRESHOLD_PAISE).toBe(5_000_000)
    expect(needsEwayBill(5_000_000 as Paise)).toBe(true)
    expect(needsEwayBill(7_500_000 as Paise)).toBe(true)
    expect(needsEwayBill(4_999_999 as Paise)).toBe(false)
  })
})

// The store's own cases for what the waiting ones covered and the provider reads now.
describe("percentFromRateBp", () => {
  it("writes basis points as the percentage Medusa's tax lines keep", () => {
    expect(percentFromRateBp(bp(150))).toBe(1.5)
    expect(percentFromRateBp(bp(250))).toBe(2.5)
    expect(percentFromRateBp(bp(1800))).toBe(18)
  })
})

describe("gstRateBp for a price that isn't whole, non-negative paise", () => {
  it("refuses it, as no piece is sold so", () => {
    expect(() => gstRateBp("apparel_threshold", 131162.5 as never, ON_SALE)).toThrow(/paise/)
    expect(() => gstRateBp("apparel_threshold", -100 as never, ON_SALE)).toThrow(/negative paise/)
  })
})
