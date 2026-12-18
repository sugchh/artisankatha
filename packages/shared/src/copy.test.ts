import { describe, expect, it } from "vitest"

import { capitalise, countInWords, fullStop, listInWords, pieceNoun, pieces } from "./copy"

// The old store's cases for listInWords, pieceNoun, countInWords and pieces, from its copy.test.ts.
// Its case for items that carry their own commas isn't here: the store's list joins every item the
// same way. Its pauseNotice cases are in pause.test.ts.

describe("listInWords", () => {
  it("joins places with commas and a final and, with no serial comma", () => {
    expect(listInWords(["Birbhum"])).toBe("Birbhum")
    expect(listInWords(["Birbhum", "Bankura"])).toBe("Birbhum and Bankura")
    expect(listInWords(["Birbhum", "Bankura", "Jhargram"])).toBe("Birbhum, Bankura and Jhargram")
  })
})

describe("pieceNoun", () => {
  it("names one piece in the singular and any other count in the plural", () => {
    expect(pieceNoun(1)).toBe("piece")
    expect(pieceNoun(0)).toBe("pieces")
    expect(pieceNoun(11)).toBe("pieces")
  })
})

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

// The store's own.
describe("capitalise", () => {
  it("capitalises a text's first letter alone", () => {
    expect(capitalise("plant fibre")).toBe("Plant fibre")
    expect(capitalise("")).toBe("")
  })
})

// The old store's case, from its catalogue/whats-included.test.ts, which kept fullStop.
describe("fullStop", () => {
  it("ends a clause with one full stop", () => {
    expect(fullStop("Dry clean")).toBe("Dry clean.")
    expect(fullStop("Dry clean.")).toBe("Dry clean.")
  })
})
