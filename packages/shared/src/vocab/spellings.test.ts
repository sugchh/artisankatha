import { describe, expect, it } from "vitest"

import { findCraft, normalizeTerm } from "./crafts"
import { COMMON_SPELLINGS, storeSpellingOf } from "./spellings"

// The old store's spellings.test.ts, whole: the lookup that the search calls for each word, and the
// form that keeps the list short.

describe("storeSpellingOf", () => {
  it("reads sari and saris as saree, and jewelry as jewellery, in any case", () => {
    expect(storeSpellingOf("sari")).toBe("saree")
    expect(storeSpellingOf("Saris")).toBe("saree")
    expect(storeSpellingOf("JEWELRY")).toBe("jewellery")
  })

  it("reads the store's own spelling and a word off the list as themselves, folded", () => {
    expect(storeSpellingOf("saree")).toBe("saree")
    expect(storeSpellingOf("Jewellery")).toBe("jewellery")
    expect(storeSpellingOf("baskets")).toBe("baskets")
    expect(storeSpellingOf("Kāntha")).toBe("kantha")
  })
})

describe("COMMON_SPELLINGS", () => {
  it("holds one folded word per spelling, each leading to a word the list does not spell again", () => {
    for (const [spelling, store] of COMMON_SPELLINGS) {
      expect(normalizeTerm(spelling)).toBe(spelling)
      expect(normalizeTerm(store)).toBe(store)
      expect(spelling).not.toContain(" ")
      expect(store).not.toContain(" ")
      expect(COMMON_SPELLINGS.has(store)).toBe(false)
    }
  })

  it("never spells a craft's name or alias, so a craft's search stays its own", () => {
    for (const [spelling] of COMMON_SPELLINGS) expect(findCraft(spelling)).toBeUndefined()
  })
})
