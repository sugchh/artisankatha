import { describe, expect, it } from "vitest"

import { foldAccents, isProductHandle, SLUG_PATTERN, slugify } from "./slug"

// One rule for every URL value the store derives from a display value: the
// state slugs, the item type facet and the craft handles alike.

describe("slugify", () => {
  it("turns a display value into a lower-case hyphenated slug", () => {
    expect(slugify("Cushion cover")).toBe("cushion-cover")
    expect(slugify("Andaman and Nicobar Islands")).toBe("andaman-and-nicobar-islands")
    expect(slugify("  Hand fan (set of 2) ")).toBe("hand-fan-set-of-2")
    expect(slugify("Dadra & Nagar Haveli")).toBe("dadra-nagar-haveli")
  })

  it("gives what the slug pattern accepts", () => {
    for (const value of ["Cushion cover", "Hand fan (set of 2)", "Jammu and Kashmir"]) {
      expect(SLUG_PATTERN.test(slugify(value))).toBe(true)
    }
  })
})

describe("SLUG_PATTERN", () => {
  it("accepts lower-case words joined by single hyphens and nothing else", () => {
    expect(SLUG_PATTERN.test("chhau-mask-making")).toBe(true)
    expect(SLUG_PATTERN.test("kantha")).toBe(true)
    expect(SLUG_PATTERN.test("Kantha")).toBe(false)
    expect(SLUG_PATTERN.test("hand--fan")).toBe(false)
    expect(SLUG_PATTERN.test("-fan")).toBe(false)
    expect(SLUG_PATTERN.test("hand fan")).toBe(false)
  })
})

describe("isProductHandle", () => {
  it("takes the slug's pattern up to 100 characters, and refuses a longer one or another script", () => {
    expect(isProductHandle("dokra-owl")).toBe(true)
    expect(isProductHandle("a".repeat(100))).toBe(true)
    expect(isProductHandle("a".repeat(101))).toBe(false)
    expect(isProductHandle("सबाई-टोकरी")).toBe(false)
    expect(isProductHandle("Dokra-Owl")).toBe(false)
  })
})

describe("foldAccents", () => {
  it("takes the accents off and leaves every other letter", () => {
    expect(foldAccents("papier-mâché-chhau-mask")).toBe("papier-mache-chhau-mask")
    expect(foldAccents("kantha")).toBe("kantha")
  })

  // A Bengali vowel is a mark on its letter, and the word is another one without it.
  it("keeps an Indic script's marks", () => {
    expect(foldAccents("কাঁথা").normalize("NFC")).toBe("কাঁথা")
  })
})
