import type { SearchParams } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { listingMetadata, urlRule } from "./canonical"

// The canonical and robots rule for a listing, one test per row of its table. The store's own file
// until the search engines' lesson brings the rest of the old canonical.test.ts, which imports the
// old catalogue answer's fixtures; these cases are the old file's, word for word.

describe("urlRule", () => {
  it("row 1: a listing with no query parameter, or only a page, is canonical to itself with the page, and indexed", () => {
    expect(urlRule("/shop", {})).toEqual({ canonical: "/shop", index: true })
    expect(urlRule("/shop/textiles", { page: "2" })).toEqual({
      canonical: "/shop/textiles?page=2",
      index: true,
    })
    expect(urlRule("/crafts/kantha", { page: "3" })).toEqual({
      canonical: "/crafts/kantha?page=3",
      index: true,
    })
    // The first page is the listing itself, and a page nobody can reach reads as it.
    expect(urlRule("/shop", { page: "1" })).toEqual({ canonical: "/shop", index: true })
    expect(urlRule("/shop", { page: "abc" })).toEqual({ canonical: "/shop", index: true })
  })

  it("row 2: a listing with any other query parameter is canonical to its path, and not indexed", () => {
    for (const params of [
      { craft: "kantha" },
      { type: ["saree", "stole"], page: "2" },
      { price: "under-1000" },
      { sort: "price_asc" },
      { q: "kantha" },
      { utm_source: "instagram" },
    ]) {
      expect(urlRule("/shop/textiles", params)).toEqual({
        canonical: "/shop/textiles",
        index: false,
      })
    }
  })
})

describe("listingMetadata", () => {
  it("names the page past the first and writes the canonical and the robots directive, follow in both cases, with no social card of its own without a photograph", () => {
    // The shop and a category have no photograph of their own: they set no
    // openGraph, so Next gives them the brand card (ADR-250).
    expect(
      listingMetadata({
        name: "All pieces",
        description: "Every piece.",
        path: "/shop",
        params: { page: "2" },
      })
    ).toEqual({
      title: "All pieces, page 2",
      description: "Every piece.",
      alternates: { canonical: "/shop?page=2" },
      robots: { index: true, follow: true },
    })
    expect(
      listingMetadata({
        name: "Textiles",
        description: "Cloth.",
        path: "/shop/textiles",
        params: { craft: "kantha" },
      })
    ).toEqual({
      title: "Textiles",
      description: "Cloth.",
      alternates: { canonical: "/shop/textiles" },
      robots: { index: false, follow: true },
    })
  })

  // The store's own case: the old store's title never names the sort order (ADR 0058).
  it("names a sort order other than the newest first, between the listing's name and its page", () => {
    const title = (params: SearchParams) =>
      listingMetadata({ name: "All pieces", description: "Every piece.", path: "/shop", params })
        .title

    expect(title({ sort: "price_asc" })).toBe("All pieces, sorted by price, low to high")
    expect(title({ sort: "price_desc", page: "2" })).toBe(
      "All pieces, sorted by price, high to low, page 2"
    )
    // The newest first is the stall's own order, and a sort order the store doesn't offer reads
    // as the newest first.
    expect(title({ sort: "newest" })).toBe("All pieces")
    expect(title({ sort: "cheapest" })).toBe("All pieces")
  })
})
