import { describe, expect, it } from "vitest"

import { CRAFTS, CRAFT_HANDLES, CRAFT_SKU_CODE, craftByHandle } from "./crafts"

// The store's own cases for the five crafts lesson 106 brings, until the old crafts.test.ts comes
// with the craft pages (slice 41).

describe("CRAFTS", () => {
  it("gives each craft its own handle and its own SKU code of 3 to 10 capitals", () => {
    expect(CRAFT_HANDLES).toEqual(["kantha", "dokra", "sabai", "pattachitra", "chhau-mask-making"])
    expect(new Set(CRAFTS.map((craft) => craft.sku_code)).size).toBe(CRAFTS.length)
    for (const craft of CRAFTS) expect(craft.sku_code).toMatch(CRAFT_SKU_CODE)
  })

  it("finds a craft by its handle, and nothing for a name or an unknown handle", () => {
    expect(craftByHandle("pattachitra")).toEqual({
      handle: "pattachitra",
      name: "Pattachitra",
      sku_code: "PATT",
    })
    expect(craftByHandle("Pattachitra")).toBeUndefined()
    expect(craftByHandle("ajrakh")).toBeUndefined()
  })
})
