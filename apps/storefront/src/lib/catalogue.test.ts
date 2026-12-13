import { describe, expect, it } from "vitest"

import { card } from "@/lib/catalogue.fixtures"

import { cardPiece, toListing } from "./catalogue"

// A listing and "Similar pieces" are the backend's: GET /store/catalog sorts, filters and pages the
// stall (ADR 0110), and the product route answers a piece's similar pieces (ADR 0114), so their
// cases are the backend resolver's. Here: what a page keeps of a card.

describe("cardPiece", () => {
  it("keeps what a card shows: the handle, the title, the price and its photograph", () => {
    expect(cardPiece(card())).toEqual({
      handle: "kantha-stole",
      title: "Kantha stole in indigo",
      price: 519000,
      photo: "https://media.localhost/kantha-stole.webp",
    })
    expect(cardPiece(card({ image: null })).photo).toBeNull()
  })
})

describe("toListing", () => {
  it("keeps a page's cards, counts and facets, and leaves what it applied behind", () => {
    const facets = { type: [], price: [] }
    expect(
      toListing({
        cards: [card()],
        total: 1,
        page: 1,
        page_size: 24,
        page_count: 1,
        facets,
        applied: { category: null, type: [], price: [], sort: "newest" },
      })
    ).toEqual({
      cards: [cardPiece(card())],
      total: 1,
      page: 1,
      page_size: 24,
      page_count: 1,
      facets,
    })
  })
})
