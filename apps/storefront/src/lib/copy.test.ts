import { describe, expect, it } from "vitest"

import { countInWords, pieces, sortPhrase } from "./copy"

// The old repo's cases for countInWords and pieces, from packages/shared/src/copy.test.ts.
describe("countInWords", () => {
  it("writes a count in words up to ten, as running text has it, and in figures past it", () => {
    expect(countInWords(1)).toBe("one")
    expect(countInWords(2)).toBe("two")
    expect(countInWords(10)).toBe("ten")
    expect(countInWords(11)).toBe("11")
    expect(countInWords(24)).toBe("24")
  })
})

describe("pieces", () => {
  it("counts pieces with the singular for one", () => {
    expect(pieces(1)).toBe("1 piece")
    expect(pieces(24)).toBe("24 pieces")
  })
})

// The store's own: the old store names no sort order in its status or its title (ADR 0058).
describe("sortPhrase", () => {
  it("names each sort order as words that follow a count", () => {
    expect(sortPhrase("newest")).toBe("newest first")
    expect(sortPhrase("price_asc")).toBe("sorted by price, low to high")
    expect(sortPhrase("price_desc")).toBe("sorted by price, high to low")
  })
})
