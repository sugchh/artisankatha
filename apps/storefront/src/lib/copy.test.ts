import { describe, expect, it } from "vitest"

import {
  capitalise,
  connectGoogleFor,
  countInWords,
  fullStop,
  googleOtherEmail,
  listInWords,
  lowerFirst,
  minutesNoun,
  pieces,
  sortPhrase,
} from "./copy"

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

// The store's own: a hold of one minute reads "1 minute" (ADR 0137).
describe("minutesNoun", () => {
  it("takes the singular for one minute and the plural for any other number", () => {
    expect(minutesNoun(1)).toBe("minute")
    expect(minutesNoun(10)).toBe("minutes")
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

// The store's own cases for the helpers a piece's page and the bag share.
describe("the sentence helpers", () => {
  it("capitalise and lower a text's first letter alone", () => {
    expect(capitalise("plant fibre")).toBe("Plant fibre")
    expect(lowerFirst("Sold out")).toBe("sold out")
    expect(capitalise("")).toBe("")
  })

  it("end a clause with one full stop", () => {
    expect(fullStop("Dry clean")).toBe("Dry clean.")
    expect(fullStop("Dry clean.")).toBe("Dry clean.")
  })

  it("join items with commas and a last and", () => {
    expect(listInWords(["cotton"])).toBe("cotton")
    expect(listInWords(["cotton", "jute", "wool"])).toBe("cotton, jute and wool")
  })
})

// The store's own: Connect Google's words on Your details (ADR 0136), which the old file never
// called.
describe("Connect Google's words", () => {
  it("name the account's email as the Google account to choose, and never Google's", () => {
    expect(connectGoogleFor("priya.sen@example.com")).toBe(
      "Connect the Google account for priya.sen@example.com."
    )
    expect(googleOtherEmail("priya.sen@example.com")).toBe(
      "That Google account has another email. Connect the Google account for priya.sen@example.com."
    )
  })
})
