import { describe, expect, it } from "vitest"

import {
  CATALOG_FACET_PHOTOS,
  CATALOG_PAGE_SIZE,
  CATALOG_QUERY_MAX,
  CatalogCard,
  CatalogProductResponse,
  CatalogQuery,
  CatalogResult,
  ProductHandle,
} from "./catalog"

// The old store's contracts/catalog.test.ts. Its case of a craft page's sold pieces is gone, with
// the option it read: a craft's page lists only the pieces that can be bought, as every listing
// does (the owner's decision of 15 December 2026). So is its line of pieces asked for by handle,
// which nothing asks (ADR 0114). A card names its piece's district and no confidence in it, since a
// saved fact is the owner's word (ADR 0112).

describe("CatalogQuery", () => {
  it.skip("slice 72: defaults to the first page of the newest pieces with nothing applied", () => {
    expect(CatalogQuery.parse({})).toEqual({
      craft: [],
      type: [],
      price: [],
      id: [],
      sort: "newest",
      page: 1,
    })
    expect(CATALOG_PAGE_SIZE).toBe(24)
  })

  it("reads a repeated parameter as one value or many, as the query parser hands it over", () => {
    expect(CatalogQuery.parse({ craft: "kantha" }).craft).toEqual(["kantha"])
    expect(CatalogQuery.parse({ craft: ["kantha", "dokra"] }).craft).toEqual(["kantha", "dokra"])
    expect(CatalogQuery.parse({ type: ["a", "b"], page: "3", sort: "price_asc" })).toMatchObject({
      type: ["a", "b"],
      page: 3,
      sort: "price_asc",
    })
  })

  it.skip("slice 72: names specific pieces by product id, as a post names its pieces (ADR-271)", () => {
    // @ts-expect-error slice 72 brings the pieces a post names
    expect(CatalogQuery.parse({ id: "prod_01JOWL" }).id).toEqual(["prod_01JOWL"])
    // @ts-expect-error slice 72 brings the pieces a post names
    expect(CatalogQuery.parse({ id: ["prod_01JOWL", "prod_01JCART"] }).id).toEqual([
      "prod_01JOWL",
      "prod_01JCART",
    ])
    expect(CatalogQuery.safeParse({ id: "" }).success).toBe(false)
  })

  // The store's own: the old contract took an empty term as no search.
  it("reads a search's term, trimmed, and refuses an empty one and one past 120 characters", () => {
    expect(CatalogQuery.parse({ q: " kantha saree " }).q).toBe("kantha saree")
    expect(CatalogQuery.parse({}).q).toBeUndefined()
    expect(CatalogQuery.safeParse({ q: " " }).success).toBe(false)
    expect(CatalogQuery.safeParse({ q: "a".repeat(CATALOG_QUERY_MAX) }).success).toBe(true)
    expect(CatalogQuery.safeParse({ q: "a".repeat(CATALOG_QUERY_MAX + 1) }).success).toBe(false)
  })

  it("refuses an unknown sort, a page below one and an empty facet value", () => {
    expect(CatalogQuery.safeParse({ sort: "popular" }).success).toBe(false)
    expect(CatalogQuery.safeParse({ page: "0" }).success).toBe(false)
    expect(CatalogQuery.safeParse({ page: "x" }).success).toBe(false)
    expect(CatalogQuery.safeParse({ craft: "" }).success).toBe(false)
  })
})

const card = {
  id: "prod_01JSAREE",
  handle: "indigo-kantha-saree",
  title: "Indigo Kantha saree",
  subtitle: null,
  image: { url: "https://media.example/1.webp", alt: "Indigo Kantha saree, spread out" },
  craft: { handle: "kantha", name: "Kantha" },
  district: "Birbhum",
  price_paise: 320000,
  stock_nature: "small_batch",
  is_assorted: false,
  availability: "in_stock",
  available_quantity: 3,
  arrived_on: "2026-09-25",
  updated_at: "2026-09-29T14:58:59.201Z",
}

describe("CatalogCard and CatalogResult", () => {
  it.skip("slice 72: accept a card and a page of results", () => {
    expect(CatalogCard.parse(card)).toEqual(card)
    const result = {
      cards: [card],
      total: 1,
      page: 1,
      page_size: 24,
      page_count: 1,
      facets: {
        craft: [{ key: "kantha", label: "Kantha", count: 1, images: [card.image] }],
        type: [{ key: "saree", label: "Saree", count: 1, images: [], plural: "sarees" }],
        price: [{ key: "3000-9999", label: "₹3,000 to ₹9,999", count: 1 }],
      },
      batches: [
        {
          handle: "september-2026",
          title: "September 2026",
          arrived_on: "2026-09-25",
          note: null,
          count: 1,
        },
      ],
      applied: {
        q: null,
        category: null,
        in_craft: null,
        craft: [],
        type: [],
        price: [],
        batch: null,
        id: [],
        sort: "newest",
      },
      did_you_mean: null,
    }
    expect(CatalogResult.parse(result)).toEqual(result)
  })

  it("carries on each craft and type value its newest listed pieces' photographs, at most ten, and none on a price band", () => {
    const photo = (n: number) => ({ url: `https://media.example/${n}.webp`, alt: `Piece ${n}` })
    const facets = {
      craft: [{ key: "kantha", label: "Kantha", count: 1, images: [card.image] }],
      type: [{ key: "saree", label: "Saree", count: 1, images: [], plural: "sarees" }],
      price: [{ key: "3000-9999", label: "₹3,000 to ₹9,999", count: 1 }],
    }
    const parse = (next: unknown) => CatalogResult.shape.facets.safeParse(next)
    expect(parse(facets).success).toBe(true)
    // As many as the home's plate and Just in show before Shop by type chooses
    // (#234, ADR 0177).
    expect(CATALOG_FACET_PHOTOS).toBe(10)
    const most = Array.from({ length: 10 }, (_, index) => photo(index))
    expect(parse({ ...facets, craft: [{ ...facets.craft[0], images: most }] }).success).toBe(true)
    expect(
      parse({ ...facets, craft: [{ ...facets.craft[0], images: [...most, photo(10)] }] }).success
    ).toBe(false)
    expect(
      parse({ ...facets, craft: [{ key: "kantha", label: "Kantha", count: 1 }] }).success
    ).toBe(false)
    expect(
      parse({ ...facets, type: [{ key: "saree", label: "Saree", count: 1, plural: null }] }).success
    ).toBe(false)
    expect(
      parse({ ...facets, craft: [{ ...facets.craft[0], images: [{ url: card.image.url }] }] })
        .success
    ).toBe(false)
    expect(parse({ ...facets, price: [{ ...facets.price[0], images: [] }] }).data?.price).toEqual(
      facets.price
    )
  })

  it("takes a facet value with no pieces, and an item type with its plural or none (ADR-150)", () => {
    const facets = CatalogResult.shape.facets.parse({
      craft: [{ key: "dokra", label: "Dokra", count: 0, images: [] }],
      type: [
        { key: "diary", label: "Diary", count: 9, images: [card.image], plural: "diaries" },
        { key: "hat", label: "Hat", count: 0, images: [], plural: null },
      ],
      price: [{ key: "10000-and-over", label: "₹10,000 and over", count: 0 }],
    })
    expect(facets.type.map((value) => [value.count, value.plural])).toEqual([
      [9, "diaries"],
      [0, null],
    ])
    expect(
      CatalogResult.shape.facets.safeParse({
        ...facets,
        type: [{ key: "hat", label: "Hat", count: 0, images: [] }],
      }).success
    ).toBe(false)
  })

  it("refuses a card with a fractional price, an unknown availability or an update with no time", () => {
    expect(CatalogCard.safeParse({ ...card, price_paise: 3200.5 }).success).toBe(false)
    expect(CatalogCard.safeParse({ ...card, availability: "reserved" }).success).toBe(false)
    expect(CatalogCard.safeParse({ ...card, updated_at: "2026-09-29" }).success).toBe(false)
  })
})

describe("ProductHandle", () => {
  it("accepts a lower-case hyphenated handle and nothing else", () => {
    expect(ProductHandle.safeParse("indigo-kantha-saree").success).toBe(true)
    expect(ProductHandle.safeParse("patt-fan-001").success).toBe(true)
    expect(ProductHandle.safeParse("Indigo Saree").success).toBe(false)
    expect(ProductHandle.safeParse("-saree").success).toBe(false)
    expect(ProductHandle.safeParse("").success).toBe(false)
  })
})

// The store's own cases, for the contract as lessons 103, 108 and 112 bring it: a listing scoped by
// category, arrival batch or craft, filtered by craft, item type and price band, in one of three
// orders, a page at a time. The old cases above that wait run once slice 72 adds the pieces a post
// names.
describe("the store's own catalogue contract", () => {
  // The old card's subtitle waits for a card that shows it.
  const { subtitle, ...today } = card

  it("defaults to the first page of the whole stall, newest first, with nothing applied", () => {
    expect(CatalogQuery.parse({})).toEqual({
      craft: [],
      type: [],
      price: [],
      sort: "newest",
      page: 1,
    })
  })

  it("reads a repeated parameter as one value or many, and a page from its digits", () => {
    expect(CatalogQuery.parse({ type: "saree" }).type).toEqual(["saree"])
    expect(CatalogQuery.parse({ type: ["saree", "stole"], price: "under-1000" })).toMatchObject({
      type: ["saree", "stole"],
      price: ["under-1000"],
    })
    expect(CatalogQuery.parse({ category: "textiles", page: "3", sort: "price_asc" })).toEqual({
      category: "textiles",
      craft: [],
      type: [],
      price: [],
      sort: "price_asc",
      page: 3,
    })
  })

  it("refuses an unknown sort, a page below one, an empty facet value and an empty category", () => {
    expect(CatalogQuery.safeParse({ sort: "popular" }).success).toBe(false)
    expect(CatalogQuery.safeParse({ page: "0" }).success).toBe(false)
    expect(CatalogQuery.safeParse({ page: "x" }).success).toBe(false)
    expect(CatalogQuery.safeParse({ type: "" }).success).toBe(false)
    expect(CatalogQuery.safeParse({ category: " " }).success).toBe(false)
  })

  it("takes 20 values in a facet and 100 characters in a value, and refuses more", () => {
    const keys = (count: number) => Array.from({ length: count }, (_, index) => `type-${index}`)
    expect(CatalogQuery.parse({ type: keys(20) }).type).toHaveLength(20)
    expect(CatalogQuery.safeParse({ type: keys(21) }).success).toBe(false)
    expect(CatalogQuery.safeParse({ price: keys(21) }).success).toBe(false)
    expect(CatalogQuery.parse({ category: "a".repeat(100), type: "b".repeat(100) })).toMatchObject({
      category: "a".repeat(100),
      type: ["b".repeat(100)],
    })
    expect(CatalogQuery.safeParse({ category: "a".repeat(101) }).success).toBe(false)
    expect(CatalogQuery.safeParse({ type: "b".repeat(101) }).success).toBe(false)
    expect(CatalogQuery.safeParse({ craft: keys(21) }).success).toBe(false)
  })

  it("takes one craft as the listing's scope, apart from the crafts ticked in its filters", () => {
    expect(CatalogQuery.parse({ in_craft: "dokra", type: "figurine" })).toMatchObject({
      in_craft: "dokra",
      craft: [],
      type: ["figurine"],
    })
    expect(CatalogQuery.safeParse({ in_craft: " " }).success).toBe(false)
    expect(CatalogQuery.safeParse({ in_craft: "a".repeat(101) }).success).toBe(false)
    expect(CatalogQuery.safeParse({ in_craft: ["dokra", "kantha"] }).success).toBe(false)
  })

  it("refuses a handle longer than 100 characters", () => {
    expect(ProductHandle.safeParse("a".repeat(100)).success).toBe(true)
    expect(ProductHandle.safeParse("a".repeat(101)).success).toBe(false)
  })

  it("accepts a card and a page of results, and a card whose stock Medusa doesn't count", () => {
    expect(CatalogCard.parse(card)).toEqual(today)
    expect(CatalogCard.parse({ ...today, available_quantity: null }).available_quantity).toBeNull()
    const result = {
      cards: [today],
      total: 1,
      page: 1,
      page_size: 24,
      page_count: 1,
      facets: {
        craft: [{ key: "kantha", label: "Kantha", count: 1, images: [card.image] }],
        type: [{ key: "saree", label: "Saree", count: 1, images: [], plural: "sarees" }],
        price: [{ key: "3000-9999", label: "₹3,000 to ₹9,999", count: 1 }],
      },
      batches: [
        {
          handle: "arrived-kantha",
          title: "Kantha",
          arrived_on: "2026-09-25",
          note: null,
          count: 1,
        },
      ],
      applied: {
        q: null,
        category: null,
        batch: null,
        in_craft: null,
        craft: [],
        type: [],
        price: [],
        sort: "newest",
      },
      did_you_mean: null,
    }
    expect(CatalogResult.parse(result)).toEqual(result)
  })

  it("takes an arrival batch's handle, and refuses an empty one", () => {
    expect(CatalogQuery.parse({ batch: "arrived-kantha" }).batch).toBe("arrived-kantha")
    expect(CatalogQuery.safeParse({ batch: " " }).success).toBe(false)
    expect(CatalogQuery.safeParse({ batch: "a".repeat(101) }).success).toBe(false)
  })

  it("refuses a card that names no craft or no district", () => {
    const { craft, district, ...nowhere } = today
    expect(CatalogCard.safeParse({ ...nowhere, craft }).success).toBe(false)
    expect(CatalogCard.safeParse({ ...nowhere, district }).success).toBe(false)
    expect(CatalogCard.safeParse({ ...today, district: null }).success).toBe(false)
  })

  it("names the place a piece comes from on its page: its state, its district and, if known, its village or cluster", () => {
    const facts = CatalogProductResponse.shape.facts.pick({
      state_code: true,
      state_name: true,
      district: true,
      cluster: true,
    })
    const place = { state_code: "in-wb", state_name: "West Bengal", district: "Birbhum" }
    expect(facts.parse({ ...place, cluster: "Nanoor" }).cluster).toBe("Nanoor")
    expect(facts.parse({ ...place, cluster: null }).cluster).toBeNull()
    expect(facts.safeParse({ ...place, cluster: null, district: null }).success).toBe(false)
  })

  it("refuses a card whose arrival day is not a day", () => {
    expect(CatalogCard.safeParse({ ...today, arrived_on: null }).success).toBe(true)
    expect(CatalogCard.safeParse({ ...today, arrived_on: "25 September" }).success).toBe(false)
  })
})
