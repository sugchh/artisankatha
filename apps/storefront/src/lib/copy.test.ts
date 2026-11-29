import { describe, expect, it } from "vitest"

import { pieces } from "./copy"

// The old repo's case for pieces, from packages/shared/src/copy.test.ts.
describe("pieces", () => {
  it("counts pieces with the singular for one", () => {
    expect(pieces(1)).toBe("1 piece")
    expect(pieces(24)).toBe("24 pieces")
  })
})
