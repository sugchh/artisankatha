import { toPaise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import type { Piece } from "@/lib/piece"

import { resolveCatalog } from "./catalogue"

// A listing worked out over the stall, as round 3's catalogue route will answer it (ADR 0053). The
// old store's resolver tests are the backend's, and come with that route.

const piece = (n: number): Piece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  price: toPaise(1000 + n),
  photo: null,
})
const STALL = Array.from({ length: 73 }, (_, index) => piece(index + 1))

describe("resolveCatalog", () => {
  it("cuts the stall into pages of 24 in its order, and counts the pieces and the pages", () => {
    const first = resolveCatalog(STALL, {})
    expect(first.cards.map((card) => card.handle)).toEqual(
      STALL.slice(0, 24).map((card) => card.handle)
    )
    expect(first).toMatchObject({ total: 73, page: 1, page_size: 24, page_count: 4 })

    const last = resolveCatalog(STALL, { page: 4 })
    expect(last.cards.map((card) => card.handle)).toEqual(["piece-73"])
    expect(last).toMatchObject({ total: 73, page: 4, page_count: 4 })
  })

  it("answers a page past the last with no cards, and a stall with no pieces with no pages", () => {
    expect(resolveCatalog(STALL, { page: 5 })).toMatchObject({ cards: [], total: 73, page: 5 })
    expect(resolveCatalog([], {})).toMatchObject({ cards: [], total: 0, page: 1, page_count: 0 })
  })
})
