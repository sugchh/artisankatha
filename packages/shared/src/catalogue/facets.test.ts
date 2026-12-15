import { describe, expect, it } from "vitest"

import { CATALOG_QUERY_MAX, CatalogQuery } from "../contracts/catalog"
import {
  FACET_KEYS,
  hasFilters,
  listingSearch,
  parseListingParams,
  parseSearchTerm,
  withoutBatch,
  withoutFacetValue,
  withoutFilters,
} from "./facets"

// The listing's URL grammar (04 E.9, E.4.2): what a listing applies from its
// search params, and the query string it writes for a state, so links, forms
// and the canonical rule agree on one spelling.

describe("parseListingParams", () => {
  it("reads nothing as the default state", () => {
    expect(parseListingParams({})).toEqual({
      craft: [],
      type: [],
      price: [],
      batch: null,
      sort: "newest",
      page: 1,
    })
  })

  it("reads the first arrival batch, trimmed, a blank one as none", () => {
    expect(parseListingParams({ batch: " arrived-kantha " }).batch).toBe("arrived-kantha")
    expect(parseListingParams({ batch: ["arrived-kantha", "arrived-sabai"] }).batch).toBe(
      "arrived-kantha"
    )
    for (const batch of ["", "  ", []]) expect(parseListingParams({ batch }).batch).toBeNull()
  })

  it("reads one value or several of each facet, trimmed, deduplicated, blanks dropped", () => {
    expect(
      parseListingParams({
        craft: "kantha",
        type: ["saree", " saree ", "", "stole"],
        price: ["1000-2999"],
      })
    ).toMatchObject({ craft: ["kantha"], type: ["saree", "stole"], price: ["1000-2999"] })
  })

  it("keeps a known sort and falls back to newest for anything else", () => {
    expect(parseListingParams({ sort: "price_asc" }).sort).toBe("price_asc")
    expect(parseListingParams({ sort: "popular" }).sort).toBe("newest")
    expect(parseListingParams({ sort: "" }).sort).toBe("newest")
  })

  it("reads a whole page number of one or more and falls back to one for anything else", () => {
    expect(parseListingParams({ page: "3" }).page).toBe(3)
    // The backend refuses a number past the safe integers, so that isn't a page either.
    for (const page of ["0", "-1", "1.5", "abc", "", "9007199254740992", "9".repeat(400)]) {
      expect(parseListingParams({ page }).page).toBe(1)
    }
  })

  it("ignores every other parameter", () => {
    expect(parseListingParams({ q: "kantha", utm_source: "ig" })).toEqual(parseListingParams({}))
  })
})

describe("hasFilters", () => {
  it("is true only when a facet value or a batch is applied; sort and page are not filters", () => {
    expect(hasFilters(parseListingParams({}))).toBe(false)
    expect(hasFilters(parseListingParams({ sort: "price_asc", page: "2" }))).toBe(false)
    expect(hasFilters(parseListingParams({ price: "under-1000" }))).toBe(true)
    expect(hasFilters(parseListingParams({ batch: "arrived-kantha" }))).toBe(true)
  })
})

describe("listingSearch", () => {
  it("writes nothing for the default state", () => {
    expect(listingSearch({})).toBe("")
    expect(listingSearch(parseListingParams({}))).toBe("")
    expect(listingSearch({ sort: "newest", page: 1 })).toBe("")
  })

  it("writes the facets in their fixed order, then a batch, then a sort and a page off their defaults", () => {
    expect(
      listingSearch({
        page: 2,
        price: ["under-1000"],
        batch: "arrived-kantha",
        sort: "price_asc",
        craft: ["kantha", "dokra"],
      })
    ).toBe("?craft=kantha&craft=dokra&price=under-1000&batch=arrived-kantha&sort=price_asc&page=2")
    expect(listingSearch({ batch: null })).toBe("")
    expect(FACET_KEYS).toEqual(["craft", "type", "price"])
  })

  it("round-trips through the parser", () => {
    const state = parseListingParams({
      type: ["saree"],
      batch: "arrived-kantha",
      sort: "price_desc",
      page: "4",
    })
    const search = listingSearch(state)
    expect(parseListingParams(Object.fromEntries(new URLSearchParams(search)))).toEqual(state)
  })

  it("writes a search's term first, encoded, before the state", () => {
    expect(listingSearch({}, "kantha")).toBe("?q=kantha")
    expect(listingSearch({ craft: ["kantha"], sort: "price_asc" }, "bell & owl")).toBe(
      "?q=bell%20%26%20owl&craft=kantha&sort=price_asc"
    )
    const search = listingSearch({ page: 2 }, "kantha saree")
    expect(parseSearchTerm(Object.fromEntries(new URLSearchParams(search)))).toBe("kantha saree")
  })
})

describe("parseSearchTerm", () => {
  it("reads the first q, trimmed", () => {
    expect(parseSearchTerm({ q: "  kantha stole " })).toBe("kantha stole")
    expect(parseSearchTerm({ q: ["dokra", "kantha"] })).toBe("dokra")
  })

  it("drops a NUL, which the backend refuses, from a term and from a filter", () => {
    expect(parseSearchTerm({ q: "kan\0tha" })).toBe("kantha")
    expect(parseSearchTerm({ q: "\0" })).toBeNull()
    expect(parseListingParams({ type: ["\0", "saree\0"] }).type).toEqual(["saree"])
  })

  it("reads a missing or blank query as no search", () => {
    for (const q of [undefined, "", "   ", []]) expect(parseSearchTerm({ q })).toBeNull()
    expect(parseSearchTerm({ sort: "price_asc" })).toBeNull()
  })

  it("cuts a query to the length the catalogue contract takes", () => {
    const term = parseSearchTerm({ q: `${"a".repeat(CATALOG_QUERY_MAX)}bcd` })
    expect(term).toBe("a".repeat(CATALOG_QUERY_MAX))
    expect(CatalogQuery.parse({ q: term }).q).toBe(term)
  })

  // The store's own, from the old store's Issue 668: an emoji takes two of the 120, and the cut
  // once left its first half, which reached the backend as one character too many.
  it("drops an emoji the cut would halve, and keeps one that fits", () => {
    const halved = parseSearchTerm({ q: `${"a".repeat(CATALOG_QUERY_MAX - 1)}😀` })
    expect(halved).toBe("a".repeat(CATALOG_QUERY_MAX - 1))
    const whole = `${"a".repeat(CATALOG_QUERY_MAX - 2)}😀`
    expect(parseSearchTerm({ q: whole })).toBe(whole)
    const emojis = parseSearchTerm({ q: "😀".repeat(70) })
    expect(emojis).toBe("😀".repeat(CATALOG_QUERY_MAX / 2))
    for (const q of [halved, whole, emojis])
      expect(CatalogQuery.safeParse({ q }).success).toBe(true)
  })
})

describe("withoutFilters", () => {
  it("removes every facet value and the batch, keeps the sort and returns to the first page", () => {
    const state = parseListingParams({
      craft: "kantha",
      price: "under-1000",
      batch: "arrived-kantha",
      sort: "price_asc",
      page: "2",
    })
    expect(withoutFilters(state)).toEqual({
      craft: [],
      type: [],
      price: [],
      batch: null,
      sort: "price_asc",
      page: 1,
    })
  })
})

describe("withoutBatch", () => {
  it("removes the batch and returns to the first page, keeping the facets and the sort", () => {
    const state = parseListingParams({
      craft: "kantha",
      batch: "arrived-kantha",
      sort: "price_asc",
      page: "2",
    })
    expect(withoutBatch(state)).toEqual({ ...state, batch: null, page: 1 })
  })
})

describe("withoutFacetValue", () => {
  it("removes one value and returns to the first page, keeping the sort", () => {
    const state = parseListingParams({ craft: ["kantha", "dokra"], sort: "price_asc", page: "3" })
    expect(withoutFacetValue(state, "craft", "kantha")).toEqual({
      craft: ["dokra"],
      type: [],
      price: [],
      batch: null,
      sort: "price_asc",
      page: 1,
    })
  })
})
