import { isHalfSent, piecesOfLines, stockMoves, type PieceLine } from "../parcel-pieces"

// The rules of an order's pieces that need no database (ADR 0192): what a line's standing parcels have,
// and what is left to move on the shelf, each read from what was written.

/** A line of three, each made of two of the same thing on the shelf unless a case says otherwise. */
const lineOf = (fulfilled: number, each = 2): PieceLine => ({
  id: "line_1",
  detail: { quantity: 3, fulfilled_quantity: fulfilled },
  variant: {
    manage_inventory: true,
    inventory_items: [{ inventory_item_id: "iitem_1", required_quantity: each }],
  },
})
const parcelOf = (id: string, quantity: number, canceled_at: string | null = null) => ({
  id,
  canceled_at,
  items: [{ line_item_id: "line_1", inventory_item_id: "iitem_1", quantity }],
})
const kept = (quantity: number, deleted_at: string | null = null) => ({
  ...{ id: "resitem_1", line_item_id: "line_1", inventory_item_id: "iitem_1" },
  ...{ location_id: "sloc_1", quantity, deleted_at },
})
const MOVE = { line_item_id: "line_1", inventory_item_id: "iitem_1", location_id: "sloc_1" }

it("counts a line's pieces in its standing parcels, those of a piece made of several and of a deleted one too", () => {
  const order = { items: [lineOf(3)], fulfillments: [parcelOf("ful_1", 4), parcelOf("ful_2", 2)] }
  expect(piecesOfLines(order)).toMatchObject([{ all: 3, sent: 3, held: 3 }])
  expect(piecesOfLines(order, "ful_1")).toMatchObject([{ held: 1 }])
  const cancelled = { ...order, fulfillments: [parcelOf("ful_1", 4, "2026-12-24"), null] }
  expect(piecesOfLines(cancelled)).toMatchObject([{ held: 0 }])
  const deleted = { ...lineOf(3), variant: null }
  const one = { items: [deleted], fulfillments: [parcelOf("ful_1", 3)] }
  expect(piecesOfLines(one)).toMatchObject([{ held: 3 }])
})

it("says that an order is half sent while its lines say less than its parcel has", () => {
  const fulfillments = [parcelOf("ful_1", 6)]
  expect(isHalfSent({ items: [lineOf(0)], fulfillments })).toBe(true)
  expect(isHalfSent({ items: [lineOf(3)], fulfillments })).toBe(false)
  expect(isHalfSent({ items: [lineOf(3)], fulfillments: [] })).toBe(false)
  expect(isHalfSent({})).toBe(false)
})

describe("what is left to move on the shelf", () => {
  /** For a line of three that says `sent`, whose parcels have `held` of them. */
  const moves = (
    way: "out" | "back",
    { sent, held }: { sent: number; held: number },
    ...reservations: ReturnType<typeof kept>[]
  ) => stockMoves([{ line: lineOf(sent), all: 3, sent, held }], reservations, way)

  it("takes a parcel's pieces off it while they are reserved, once, and keeps the rest of the line", () => {
    const all = { sent: 3, held: 3 }
    expect(moves("out", all, kept(6))).toEqual([
      { ...MOVE, shelf: -6, reserved: 0, live: ["resitem_1"] },
    ])
    expect(moves("out", all, kept(6, "2026-12-24"))).toEqual([])
    const some = { sent: 2, held: 2 }
    expect(moves("out", some, kept(6))).toEqual([
      { ...MOVE, shelf: -4, reserved: 2, live: ["resitem_1"] },
    ])
    expect(moves("out", some, kept(2))).toEqual([])
  })

  it("lets go of a reservation that an edit left, and takes nothing off for it", () => {
    expect(moves("out", { sent: 3, held: 3 }, kept(2))).toEqual([
      { ...MOVE, shelf: 0, reserved: 0, live: ["resitem_1"] },
    ])
  })

  it("puts them back while they aren't reserved, once, beside what the line has reserved", () => {
    const all = { sent: 3, held: 0 }
    expect(moves("back", all, kept(6, "2026-12-24"))).toEqual([
      { ...MOVE, shelf: 6, reserved: 6, live: [] },
    ])
    expect(moves("back", all, kept(6))).toEqual([])
    const some = { sent: 2, held: 0 }
    expect(moves("back", some, kept(2))).toEqual([
      { ...MOVE, shelf: 4, reserved: 6, live: ["resitem_1"] },
    ])
    expect(moves("back", some, kept(6))).toEqual([])
  })

  it("moves nothing of a piece that was never reserved, that isn't counted, or that is deleted", () => {
    const all = { all: 3, sent: 3, held: 0 }
    expect(moves("back", all)).toEqual([])
    const uncounted = { ...lineOf(3), variant: { ...lineOf(3).variant, manage_inventory: false } }
    expect(stockMoves([{ ...all, line: uncounted }], [kept(6, "2026-12-24")], "back")).toEqual([])
    const deleted = { ...lineOf(3), variant: null }
    expect(stockMoves([{ ...all, line: deleted }], [kept(6, "2026-12-24")], "back")).toEqual([])
  })
})
