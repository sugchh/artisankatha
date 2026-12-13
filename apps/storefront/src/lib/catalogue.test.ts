import { toPaise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import type { StallPiece } from "@/lib/piece"

import { similarTo } from "./catalogue"

// "Similar pieces" worked out over the stall, until the catalogue's product route answers them
// with slice 32. A listing is the backend's since lesson 103: GET /store/catalog sorts, filters
// and pages it (ADR 0110), and its cases are the backend resolver's.

const piece = (n: number, ...categories: string[]): StallPiece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  price: toPaise(1000 + n),
  photo: null,
  categories,
})
const handles = (cards: readonly { handle: string }[]) => cards.map((card) => card.handle)

describe("similarTo", () => {
  /** The categories a shopper may see: the store's own, never one the operator keeps internal. */
  const SHOWN = new Set(["textiles", "art", "home-and-living"])
  // The newest first, as the stall comes. Piece 3 is a textile, as are pieces 2, 4, 5, 7 and 8.
  const ROW = [
    piece(1, "art"),
    piece(2, "textiles"),
    piece(3, "textiles"),
    piece(4, "textiles"),
    piece(5, "textiles"),
    piece(6, "art"),
    piece(7, "textiles"),
    piece(8, "textiles"),
  ]

  it("offers the newest pieces of the piece's category, four at most, never the piece itself", () => {
    expect(handles(similarTo("piece-3", ROW, SHOWN))).toEqual([
      "piece-2",
      "piece-4",
      "piece-5",
      "piece-7",
    ])
  })

  it("hands a card what a card shows, and leaves the piece's categories and item type behind", () => {
    expect(similarTo("piece-1", ROW, SHOWN)).toEqual([
      { handle: "piece-6", title: "Piece 6", price: toPaise(1006), photo: null },
    ])
  })

  it("takes the pieces of every category the piece is in, in the stall's order", () => {
    const row = [
      piece(1, "art"),
      piece(2, "textiles"),
      piece(3, "art", "textiles"),
      piece(4, "home-and-living"),
    ]
    expect(handles(similarTo("piece-3", row, SHOWN))).toEqual(["piece-1", "piece-2"])
  })

  it("makes no piece similar by a category the operator keeps internal", () => {
    const row = [piece(1, "featured"), piece(2, "featured", "art"), piece(3, "art")]
    expect(similarTo("piece-1", row, SHOWN)).toEqual([])
    expect(handles(similarTo("piece-2", row, SHOWN))).toEqual(["piece-3"])
  })

  it("has none for a piece in no category, nor for one the stall doesn't hold", () => {
    expect(similarTo("piece-1", [piece(1), piece(2), piece(3, "art")], SHOWN)).toEqual([])
    expect(similarTo("piece-9", ROW, SHOWN)).toEqual([])
  })
})
