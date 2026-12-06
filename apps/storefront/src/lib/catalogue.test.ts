import { toPaise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import type { StallPiece } from "@/lib/piece"

import { resolveCatalog, similarTo } from "./catalogue"

// A listing worked out over the stall, as round 3's catalogue route will answer it (ADR 0053). The
// old store's resolver tests are the backend's, and come with that route.

const piece = (n: number, ...categories: string[]): StallPiece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  price: toPaise(1000 + n),
  photo: null,
  categories,
  type: null,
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

  it("hands a card what a card shows, and leaves the piece's categories and item type behind", () => {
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
    type: null,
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

// The old store's resolver tests count the craft facet as well. These are its cases for the item
// type and price facets, over a stall of the store's own (ADR 0061).
describe("resolveCatalog's filters and facets", () => {
  // Seven pieces in the stall's order, the newest first: five item types and a bowl with none,
  // the four price bands, three kinds of piece.
  const held = (
    handle: string,
    type: Readonly<{ key: string; label: string }> | null,
    rupees: number,
    category: string
  ): StallPiece => ({
    handle,
    title: handle,
    price: toPaise(rupees),
    photo: null,
    categories: [category],
    type,
  })
  const SAREE = { key: "saree", label: "Saree" }
  const FACETED = [
    held("indigo-saree", SAREE, 4500, "textiles"),
    held("red-cushion", { key: "cushion-cover", label: "Cushion cover" }, 850, "home-and-living"),
    held("jamdani-saree", SAREE, 950, "textiles"),
    held("kantha-stole", { key: "stole", label: "Stole" }, 3200, "textiles"),
    held("sabai-basket", { key: "basket", label: "Basket" }, 12000, "home-and-living"),
    held("bell-metal-owl", { key: "figurine", label: "Figurine" }, 2200, "art"),
    held("plain-bowl", null, 600, "home-and-living"),
  ]
  const counts = (values: readonly { key: string; count: number }[]) =>
    values.map(({ key, count }) => [key, count])

  it("filters by several values of one facet at once, in the stall's order", () => {
    expect(handles(resolveCatalog(FACETED, { type: ["saree", "stole"] }).cards)).toEqual([
      "indigo-saree",
      "jamdani-saree",
      "kantha-stole",
    ])
    expect(
      handles(resolveCatalog(FACETED, { price: ["under-1000", "10000-and-over"] }).cards)
    ).toEqual(["red-cushion", "jamdani-saree", "sabai-basket", "plain-bowl"])
  })

  it("keeps a piece only when it passes every facet, and counts and pages only those", () => {
    const result = resolveCatalog(FACETED, { type: ["saree"], price: ["under-1000"] })

    expect(handles(result.cards)).toEqual(["jamdani-saree"])
    expect(result).toMatchObject({ total: 1, page_count: 1 })
  })

  it("counts each facet with the other filters applied but not its own", () => {
    const sarees = resolveCatalog(FACETED, { type: ["saree"] })
    // A ticked saree hides no other type's count.
    expect(counts(sarees.facets.type)).toEqual([
      ["saree", 2],
      ["basket", 1],
      ["cushion-cover", 1],
      ["figurine", 1],
      ["stole", 1],
    ])
    expect(counts(sarees.facets.price)).toEqual([
      ["under-1000", 1],
      ["1000-2999", 0],
      ["3000-9999", 1],
      ["10000-and-over", 0],
    ])

    const narrowed = resolveCatalog(FACETED, { type: ["saree"], price: ["under-1000"] })
    expect(narrowed.facets.type).toEqual([
      { key: "saree", label: "Saree", count: 1 },
      { key: "basket", label: "Basket", count: 0 },
      { key: "cushion-cover", label: "Cushion cover", count: 1 },
      { key: "figurine", label: "Figurine", count: 0 },
      { key: "stole", label: "Stole", count: 0 },
    ])
    expect(counts(narrowed.facets.price)).toEqual(counts(sarees.facets.price))
  })

  it("keeps every value the listing holds, at zero where the other filters leave it none, and the four price bands", () => {
    // The types keep their places, most pieces first, whatever the filter.
    const dearest = resolveCatalog(FACETED, { price: ["10000-and-over"] })
    expect(counts(dearest.facets.type)).toEqual([
      ["saree", 0],
      ["basket", 1],
      ["cushion-cover", 0],
      ["figurine", 0],
      ["stole", 0],
    ])
    expect(dearest.facets.price.map(({ label }) => label)).toEqual([
      "Under ₹1,000",
      "₹1,000 to ₹2,999",
      "₹3,000 to ₹9,999",
      "₹10,000 and over",
    ])

    // A category holds only its own values. The bowl has no item type, and its price counts.
    const home = resolveCatalog(FACETED, { category: "home-and-living" })
    expect(counts(home.facets.type)).toEqual([
      ["basket", 1],
      ["cushion-cover", 1],
    ])
    expect(counts(home.facets.price)).toEqual([
      ["under-1000", 2],
      ["1000-2999", 0],
      ["3000-9999", 0],
      ["10000-and-over", 1],
    ])

    // A listing with nothing in it offers no item type, and the bands at zero.
    const empty = resolveCatalog(FACETED, { category: "jewellery" })
    expect(empty.facets.type).toEqual([])
    expect(empty.facets.price.map(({ count }) => count)).toEqual([0, 0, 0, 0])
  })

  it("leaves a piece without an item type out of a type filter, and lists a value nobody holds nowhere", () => {
    expect(handles(resolveCatalog(FACETED, { type: ["basket", "cushion-cover"] }).cards)).toEqual([
      "red-cushion",
      "sabai-basket",
    ])

    const teapots = resolveCatalog(FACETED, { type: ["teapot"] })
    expect(teapots).toMatchObject({ cards: [], total: 0, page_count: 0 })
    expect(teapots.facets.type.map(({ key }) => key)).not.toContain("teapot")
    expect(teapots.facets.price.map(({ count }) => count)).toEqual([0, 0, 0, 0])
  })
})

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
