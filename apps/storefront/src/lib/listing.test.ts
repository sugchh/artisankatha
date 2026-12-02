import { describe, expect, it } from "vitest"

import { hasPage, pageWindow } from "./listing"

// The store's own file until the old lib/listing.test.ts comes whole with slice 28 (ADR 0052): it
// imports the old catalogue answer's fixtures. pageWindow's cases are the old file's, word for
// word. hasPage is the store's own: the old listing page writes the rule inline.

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

describe("hasPage", () => {
  it("has every page up to the last", () => {
    expect(hasPage({ page: 1, page_count: 4 })).toBe(true)
    expect(hasPage({ page: 4, page_count: 4 })).toBe(true)
  })

  it("has no page past the last", () => {
    expect(hasPage({ page: 5, page_count: 4 })).toBe(false)
  })

  it("has a first page with no pieces, where the listing shows its empty state", () => {
    expect(hasPage({ page: 1, page_count: 0 })).toBe(true)
    expect(hasPage({ page: 2, page_count: 0 })).toBe(false)
  })
})
