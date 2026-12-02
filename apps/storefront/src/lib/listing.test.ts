import { describe, expect, it } from "vitest"

import { pageWindow } from "./listing"

// The store's own file until the old lib/listing.test.ts comes whole with slice 28 (ADR 0052): it
// imports the old catalogue answer's fixtures. These cases are the old file's, word for word.

describe("pageWindow", () => {
  it("lists every page up to seven", () => {
    expect(pageWindow(1, 1)).toEqual([1])
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it("keeps the first and last pages and the current page's neighbours, with gaps", () => {
    expect(pageWindow(1, 12)).toEqual([1, 2, 3, 4, 5, "gap", 12])
    expect(pageWindow(4, 12)).toEqual([1, 2, 3, 4, 5, "gap", 12])
    expect(pageWindow(5, 12)).toEqual([1, "gap", 4, 5, 6, "gap", 12])
    expect(pageWindow(9, 12)).toEqual([1, "gap", 8, 9, 10, 11, 12])
    expect(pageWindow(12, 12)).toEqual([1, "gap", 8, 9, 10, 11, 12])
  })
})
