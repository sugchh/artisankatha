import { describe, expect, it } from "vitest"

import { craftAndDistrict } from "./place"

// A card, the bag drawer and a bag line name the craft and the district (ADR-160). The old repo's
// test: a card holds its district itself, with no confidence in it, since a saved fact is the
// owner's word (ADR 0112).

describe("craftAndDistrict", () => {
  it("names the craft, then its district", () => {
    expect(craftAndDistrict({ craft: { name: "Dokra" }, district: "Bankura" })).toBe(
      "Dokra, Bankura"
    )
  })
})
