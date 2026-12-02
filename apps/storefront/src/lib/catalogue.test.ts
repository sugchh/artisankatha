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
})
