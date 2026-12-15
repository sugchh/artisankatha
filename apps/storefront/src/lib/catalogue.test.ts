import { describe, expect, it } from "vitest"

import { card } from "@/lib/catalogue.fixtures"

import { cardPiece, toListing } from "./catalogue"

// A listing and "Similar pieces" are the backend's: GET /store/catalog sorts, filters and pages the
// stall (ADR 0110), and the product route answers a piece's similar pieces (ADR 0114), so their
// cases are the backend resolver's. Here: what a page keeps of a card, on the day it is drawn.

const TODAY = "2026-12-14"

describe("cardPiece", () => {
  it("keeps what a card shows: the handle, the title, its craft and district, the price, its photograph, its badge and its count", () => {
    expect(cardPiece(card(), TODAY)).toEqual({
      handle: "kantha-stole",
      title: "Kantha stole in indigo",
      craftLine: "Kantha, Birbhum",
      price: 519000,
      photo: "https://media.localhost/kantha-stole.webp",
      badge: { kind: "one_of_a_kind", label: "One of a kind" },
      left: null,
    })
    expect(cardPiece(card({ image: null }), TODAY).photo).toBeNull()
  })

  it("gives a small batch that arrived under 21 days ago its arrival's badge, and its count at five or fewer", () => {
    const batch = card({ stock_nature: "small_batch", available_quantity: 3 })
    expect(cardPiece({ ...batch, arrived_on: "2026-12-11" }, TODAY)).toMatchObject({
      badge: { kind: "arrived", label: "Arrived 11 Dec" },
      left: 3,
    })
    expect(cardPiece({ ...batch, arrived_on: "2026-11-23" }, TODAY).badge).toBeNull()
    expect(cardPiece({ ...batch, available_quantity: 6 }, TODAY).left).toBeNull()
    expect(cardPiece({ ...batch, available_quantity: null }, TODAY).left).toBeNull()
  })

  it("states no count for a made-to-order piece, whose badge says it", () => {
    const made = card({
      stock_nature: "made_to_order",
      availability: "made_to_order",
      available_quantity: null,
    })
    expect(cardPiece(made, TODAY)).toMatchObject({
      badge: { kind: "made_to_order", label: "Made to order" },
      left: null,
    })
  })
})

describe("toListing", () => {
  it("keeps a page's cards, counts, facets and the stall's batches, and leaves what it applied behind", () => {
    const facets = { craft: [], type: [], price: [] }
    const batches = [
      { handle: "arrived-kantha", title: "Kantha", arrived_on: "2026-12-11", note: null, count: 3 },
    ]
    expect(
      toListing(
        {
          cards: [card()],
          total: 1,
          page: 1,
          page_size: 24,
          page_count: 1,
          facets,
          batches,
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
          did_you_mean: "Kantha",
        },
        TODAY
      )
    ).toEqual({
      cards: [cardPiece(card(), TODAY)],
      total: 1,
      page: 1,
      page_size: 24,
      page_count: 1,
      facets,
      batches,
      did_you_mean: "Kantha",
    })
  })
})
