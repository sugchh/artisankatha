import { toPaise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import type { StallPiece } from "@/lib/piece"

import { resolveCatalog } from "./catalogue"

// A listing worked out over the stall, as round 3's catalogue route will answer it (ADR 0053). The
// old store's resolver tests are the backend's, and come with that route.

const piece = (n: number, ...categories: string[]): StallPiece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  price: toPaise(1000 + n),
  photo: null,
  categories,
})
const STALL = Array.from({ length: 73 }, (_, index) => piece(index + 1))

const handles = (cards: readonly { handle: string }[]) => cards.map((card) => card.handle)

describe("resolveCatalog", () => {
  it("cuts the stall into pages of 24 in its order, and counts the pieces and the pages", () => {
    const first = resolveCatalog(STALL, {})
    expect(handles(first.cards)).toEqual(handles(STALL.slice(0, 24)))
    expect(first).toMatchObject({ total: 73, page: 1, page_size: 24, page_count: 4 })

    const last = resolveCatalog(STALL, { page: 4 })
    expect(handles(last.cards)).toEqual(["piece-73"])
    expect(last).toMatchObject({ total: 73, page: 4, page_count: 4 })
  })

  it("answers a page past the last with no cards, and a stall with no pieces with no pages", () => {
    expect(resolveCatalog(STALL, { page: 5 })).toMatchObject({ cards: [], total: 73, page: 5 })
    expect(resolveCatalog([], {})).toMatchObject({ cards: [], total: 0, page: 1, page_count: 0 })
  })

  // 60 pieces: each odd one a textile, each even one art, and piece 2 both. So 31 textiles.
  const MIXED = Array.from({ length: 60 }, (_, index) =>
    index % 2 === 0 ? piece(index + 1, "textiles") : piece(index + 1, "art")
  ).with(1, piece(2, "art", "textiles"))

  it("keeps one category's pieces in the stall's order, and counts and pages only those", () => {
    const first = resolveCatalog(MIXED, { category: "textiles" })
    expect(handles(first.cards).slice(0, 4)).toEqual(["piece-1", "piece-2", "piece-3", "piece-5"])
    expect(first).toMatchObject({ total: 31, page: 1, page_count: 2 })

    const second = resolveCatalog(MIXED, { category: "textiles", page: 2 })
    expect(handles(second.cards)).toEqual([
      "piece-47",
      "piece-49",
      "piece-51",
      "piece-53",
      "piece-55",
      "piece-57",
      "piece-59",
    ])
    expect(second).toMatchObject({ total: 31, page: 2, page_count: 2 })
  })

  it("hands a card what a card shows, and leaves the piece's categories behind", () => {
    const [card] = resolveCatalog(MIXED, { category: "textiles" }).cards

    expect(card).toEqual({ handle: "piece-1", title: "Piece 1", price: toPaise(1001), photo: null })
  })

  it("answers a category that no piece is in with no cards and no pages", () => {
    expect(resolveCatalog(MIXED, { category: "jewellery" })).toMatchObject({
      cards: [],
      total: 0,
      page_count: 0,
    })
  })

  // Four pieces in the stall's order, the newest first. Two cost the same.
  const priced = (handle: string, title: string, rupees: number): StallPiece => ({
    handle,
    title,
    price: toPaise(rupees),
    photo: null,
    categories: [],
  })
  const PRICED = [
    priced("stole", "Kantha stole", 2400),
    priced("basket", "Sabai basket", 950),
    priced("horse", "Dokra horse", 950),
    priced("scroll", "Pattachitra scroll", 5200),
  ]

  it("keeps the stall's order for the newest first, which is also the order nobody asked for", () => {
    const stallOrder = ["stole", "basket", "horse", "scroll"]

    expect(handles(resolveCatalog(PRICED, { sort: "newest" }).cards)).toEqual(stallOrder)
    expect(handles(resolveCatalog(PRICED, {}).cards)).toEqual(stallOrder)
  })

  it("sorts by price both ways, and two pieces at one price by name", () => {
    expect(handles(resolveCatalog(PRICED, { sort: "price_asc" }).cards)).toEqual([
      "horse",
      "basket",
      "stole",
      "scroll",
    ])
    expect(handles(resolveCatalog(PRICED, { sort: "price_desc" }).cards)).toEqual([
      "scroll",
      "stole",
      "horse",
      "basket",
    ])
  })

  it("sorts the whole listing before it cuts a page, so page 2 goes on where page 1 ended", () => {
    // Piece n costs ₹1,000 and n more, so from the highest price down it is piece 73 to piece 1.
    const first = resolveCatalog(STALL, { sort: "price_desc" })
    expect(handles(first.cards).at(0)).toBe("piece-73")
    expect(handles(first.cards).at(-1)).toBe("piece-50")

    const second = resolveCatalog(STALL, { sort: "price_desc", page: 2 })
    expect(handles(second.cards).at(0)).toBe("piece-49")
    expect(second).toMatchObject({ total: 73, page: 2, page_count: 4 })
  })

  it("sorts one category's pieces alone, and leaves the stall's own order as it was", () => {
    const before = handles(MIXED)
    const textiles = resolveCatalog(MIXED, { category: "textiles", sort: "price_desc" })

    expect(handles(textiles.cards).slice(0, 3)).toEqual(["piece-59", "piece-57", "piece-55"])
    expect(textiles).toMatchObject({ total: 31, page_count: 2 })
    expect(handles(MIXED)).toEqual(before)
  })
})
