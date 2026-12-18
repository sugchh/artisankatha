import { describe, expect, it } from "vitest"

import { connectGoogleFor, googleOtherEmail, lowerFirst, minutesNoun, sortPhrase } from "./copy"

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

// The store's own.
describe("lowerFirst", () => {
  it("lowers a text's first letter alone", () => {
    expect(lowerFirst("Sold out")).toBe("sold out")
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
