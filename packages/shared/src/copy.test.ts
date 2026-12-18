import { describe, expect, it } from "vitest"

import { pieceNoun, pieces } from "./copy"

// The old store's cases for pieceNoun and pieces, from its copy.test.ts. Its other copy rules stay
// in the storefront's lib/copy.ts, which only the pages write.

describe("pieceNoun", () => {
  it("names one piece in the singular and any other count in the plural", () => {
    expect(pieceNoun(1)).toBe("piece")
    expect(pieceNoun(0)).toBe("pieces")
    expect(pieceNoun(11)).toBe("pieces")
  })
})

describe("pieces", () => {
  it("counts pieces with the singular for one", () => {
    expect(pieces(1)).toBe("1 piece")
    expect(pieces(24)).toBe("24 pieces")
  })
})
