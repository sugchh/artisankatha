import {
  DOCUMENT_NUMBER_MAX_LENGTH,
  TAX_DOCUMENT_SERIES,
  documentLockKey,
  documentNumber,
} from "../numbering"

// The number formats of the two series (04 C.4; CGST Rules 46 and 53): the
// series, the financial year and a zero-padded sequence, never more than 16
// characters, so a number past the last that fits is refused rather than
// written long.

describe("documentNumber", () => {
  it("writes an invoice number in 15 characters and a credit-note number in 16", () => {
    expect(documentNumber("AK", "26-27", 123)).toBe("AK/26-27/000123")
    expect(documentNumber("AKCN", "26-27", 7)).toBe("AKCN/26-27/00007")
    expect(documentNumber("AK", "26-27", 123)).toHaveLength(15)
    expect(documentNumber("AKCN", "26-27", 7)).toHaveLength(16)
  })

  it("keeps the last number of each series within 16 characters", () => {
    for (const series of Object.values(TAX_DOCUMENT_SERIES)) {
      const last = series === "AK" ? 999_999 : 99_999
      expect(documentNumber(series, "99-00", last).length).toBeLessThanOrEqual(
        DOCUMENT_NUMBER_MAX_LENGTH
      )
    }
  })

  it("refuses a sequence past the last that fits, a sequence below one or a fraction", () => {
    expect(() => documentNumber("AK", "26-27", 1_000_000)).toThrow(/AK has no number past 999999/)
    expect(() => documentNumber("AKCN", "26-27", 100_000)).toThrow(/AKCN has no number past 99999/)
    expect(() => documentNumber("AK", "26-27", 0)).toThrow(/whole number from 1/)
    expect(() => documentNumber("AK", "26-27", 1.5)).toThrow(/whole number from 1/)
  })

  it("refuses a financial year not written as the series write it", () => {
    expect(() => documentNumber("AK", "2026-27", 1)).toThrow(/financial year/)
  })
})

describe("documentLockKey", () => {
  it("is one lock per series and financial year", () => {
    expect(documentLockKey("AK", "26-27")).toBe("invoice:AK:26-27")
    expect(documentLockKey("AKCN", "26-27")).toBe("invoice:AKCN:26-27")
  })
})

describe("TAX_DOCUMENT_SERIES", () => {
  it("numbers invoices in AK and credit notes in AKCN", () => {
    expect(TAX_DOCUMENT_SERIES).toEqual({ invoice: "AK", credit_note: "AKCN" })
  })
})
