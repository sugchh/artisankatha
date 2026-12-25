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
/** When the line's parcel was made. Its reservation is from the order, unless an edit made it anew. */
const PARCEL_AT = "2026-12-20T10:00:00.000Z"
const kept = (
  quantity: number,
  deleted_at: string | null = null,
  inventory_item_id = "iitem_1"
) => ({
  ...{ id: "resitem_1", line_item_id: "line_1", inventory_item_id },
  ...{ location_id: "sloc_1", quantity, deleted_at, created_at: "2026-12-19T10:00:00.000Z" },
})
const edited = (quantity: number, inventory_item_id = "iitem_1") => ({
  ...kept(quantity, null, inventory_item_id),
  ...{ id: "resitem_2", created_at: "2026-12-21T10:00:00.000Z" },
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

it("says when a line's newest parcel was made, the one that is being cancelled too", () => {
  const made = (id: string, created_at: string) => ({ ...parcelOf(id, 2), created_at })
  const fulfillments = [made("ful_1", PARCEL_AT), made("ful_2", "2026-12-22T10:00:00.000Z")]
  const parcelAt = new Date("2026-12-22T10:00:00.000Z").getTime()
  expect(piecesOfLines({ items: [lineOf(2)], fulfillments }, "ful_2")).toMatchObject([{ parcelAt }])
  expect(piecesOfLines({ items: [lineOf(2)] })).toMatchObject([{ parcelAt: Infinity }])
})

it("says that an order is half sent while its lines say less than its parcel has", () => {
  const fulfillments = [parcelOf("ful_1", 6)]
  expect(isHalfSent({ items: [lineOf(0)], fulfillments })).toBe(true)
  expect(isHalfSent({ items: [lineOf(3)], fulfillments })).toBe(false)
  expect(isHalfSent({ items: [lineOf(3)], fulfillments: [] })).toBe(false)
  expect(isHalfSent({})).toBe(false)
})

describe("what is left to move on the shelf", () => {
  const parcelAt = new Date(PARCEL_AT).getTime()
  type Rows = ReturnType<typeof kept>[]
  /** For a line of three that says `sent`, whose parcels have `held` of them: what moves, and by which. */
  const moves = (
    way: "out" | "back",
    { sent, held }: { sent: number; held: number },
    ...reservations: Rows
  ) =>
    stockMoves([{ line: lineOf(sent), all: 3, sent, held, parcelAt }], reservations, way).map(
      ({ by, ...move }) => ({ ...move, by: by?.id ?? null })
    )
  const OF_THE_ORDER = { ...MOVE, by: "resitem_1", over: [] }

  it("takes a parcel's pieces off it while they are reserved, once, and keeps the rest of the line", () => {
    const all = { sent: 3, held: 3 }
    expect(moves("out", all, kept(6))).toEqual([
      { ...MOVE, shelf: -6, reserved: 0, by: null, over: ["resitem_1"] },
    ])
    expect(moves("out", all, kept(6, "2026-12-24"))).toEqual([])
    const some = { sent: 2, held: 2 }
    expect(moves("out", some, kept(6))).toEqual([{ ...OF_THE_ORDER, shelf: -4, reserved: 2 }])
    expect(moves("out", some, kept(2))).toEqual([])
  })

  it("lets go of a reservation that an edit left, and takes nothing off for it", () => {
    expect(moves("out", { sent: 3, held: 3 }, kept(2))).toEqual([
      { ...MOVE, shelf: 0, reserved: 0, by: null, over: ["resitem_1"] },
    ])
  })

  it("takes nothing off for the reservation of an edit after the parcel, which has the pieces that went too", () => {
    const sent = { sent: 1, held: 1 }
    const left = { ...MOVE, shelf: 0, reserved: 4, by: "resitem_2", over: [] }
    expect(moves("out", sent, edited(6), kept(2, "2026-12-20"))).toEqual([left])
    expect(moves("out", sent, edited(4), kept(2, "2026-12-20"))).toEqual([])
    // A line that doesn't say yet that they went has them on the shelf, whoever made its reservation.
    expect(moves("out", { sent: 0, held: 1 }, edited(6), kept(2, "2026-12-20"))).toEqual([
      { ...left, shelf: -2 },
    ])
  })

  it("puts them back while they aren't reserved, once, beside what the line has reserved", () => {
    const all = { sent: 3, held: 0 }
    expect(moves("back", all, kept(6, "2026-12-24"))).toEqual([
      { ...OF_THE_ORDER, shelf: 6, reserved: 6 },
    ])
    expect(moves("back", all, kept(6))).toEqual([])
    const some = { sent: 2, held: 0 }
    expect(moves("back", some, kept(2))).toEqual([{ ...OF_THE_ORDER, shelf: 4, reserved: 6 }])
    expect(moves("back", some, kept(6))).toEqual([])
    // Beside an edit's, whether it has only what is left or all of it.
    for (const more of [edited(4), edited(6)]) {
      expect(moves("back", { sent: 1, held: 0 }, more, kept(2, "2026-12-20"))).toEqual([
        { ...OF_THE_ORDER, shelf: 2, reserved: 6, over: ["resitem_2"] },
      ])
    }
  })

  it("moves each kind of a piece made of two by its own reservation", () => {
    const line = lineOf(1)
    const inventory_items = [
      { inventory_item_id: "iitem_1", required_quantity: 2 },
      { inventory_item_id: "iitem_2", required_quantity: 1 },
    ]
    const set = { ...line, variant: { ...line.variant, inventory_items } }
    const pieces = { line: set, all: 3, sent: 1, held: 1, parcelAt }
    const rows = [edited(6), kept(2, "2026-12-20"), kept(3, null, "iitem_2")]
    expect(stockMoves([pieces], rows, "out")).toMatchObject([
      { inventory_item_id: "iitem_1", shelf: 0, reserved: 4 },
      { inventory_item_id: "iitem_2", shelf: -1, reserved: 2 },
    ])
  })

  it("moves nothing of a piece that was never reserved, that isn't counted, or that is deleted", () => {
    const all = { all: 3, sent: 3, held: 0, parcelAt }
    expect(moves("back", all)).toEqual([])
    const uncounted = { ...lineOf(3), variant: { ...lineOf(3).variant, manage_inventory: false } }
    expect(stockMoves([{ ...all, line: uncounted }], [kept(6, "2026-12-24")], "back")).toEqual([])
    const deleted = { ...lineOf(3), variant: null }
    expect(stockMoves([{ ...all, line: deleted }], [kept(6, "2026-12-24")], "back")).toEqual([])
  })
})
