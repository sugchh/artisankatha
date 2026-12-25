import { unreservedLines, type OrderStock, type ReservationRow } from "../unreserved"

// The store's own cases (ADR 0193): which pieces of an order nothing keeps for it, from the order's
// lines and Medusa's reservations. Medusa deletes a reservation once its piece is shipped, cancelled
// or edited, and the row stays, so a line with no row at all is one whose reservation was never made.

type Line = NonNullable<NonNullable<OrderStock["items"]>[number]>

/** A line of one counted piece, whose reservation names the inventory item `iitem_<id>`. */
const line = (id: string, changes: Partial<Line> = {}): Line => ({
  id,
  title: `Kantha ${id}`,
  detail: { quantity: 1, fulfilled_quantity: 0 },
  variant: {
    manage_inventory: true,
    allow_backorder: false,
    inventory_items: [{ inventory_item_id: `iitem_${id}`, required_quantity: 1 }],
  },
  ...changes,
})
const reserved = (id: string, changes: Partial<ReservationRow> = {}): ReservationRow => ({
  line_item_id: id,
  inventory_item_id: `iitem_${id}`,
  quantity: 1,
  deleted_at: null,
  ...changes,
})
const gone = { deleted_at: "2026-12-22T12:00:00.000Z" }
const order = (...items: Line[]): OrderStock => ({ id: "order_1", status: "pending", items })

/** The unreserved lines, each with whether its reservation was never made. */
const unreserved = (given: OrderStock, ...rows: ReservationRow[]) =>
  unreservedLines(given, rows).map(({ line_item_id, never }) => [line_item_id, never])

describe("the pieces of an order that nothing keeps for it", () => {
  it("are none when each piece is reserved, and each one whose reservation was never made", () => {
    const both = order(line("stole"), line("saree"))
    expect(unreserved(both, reserved("stole"), reserved("saree"))).toEqual([])
    expect(unreserved(both, reserved("stole"))).toEqual([["saree", true]])
    expect(unreserved(both)).toEqual([
      ["stole", true],
      ["saree", true],
    ])
  })

  it("say what to reserve: each inventory item's units, for what is left to send", () => {
    const pair = line("pair", {
      detail: { quantity: 3, fulfilled_quantity: 1 },
      variant: {
        manage_inventory: true,
        allow_backorder: true,
        inventory_items: [
          { inventory_item_id: "iitem_left", required_quantity: 1 },
          { inventory_item_id: "iitem_bead", required_quantity: 4 },
        ],
      },
    })
    expect(unreservedLines(order(pair), [])).toEqual([
      {
        line_item_id: "pair",
        title: "Kantha pair",
        never: true,
        needs: [
          { inventory_item_id: "iitem_left", quantity: 2, allow_backorder: true },
          { inventory_item_id: "iitem_bead", quantity: 8, allow_backorder: true },
        ],
      },
    ])
  })

  it("are none of a cancelled order, a shipped or returned piece, or one that nobody counts", () => {
    const cancelled = { ...order(line("stole")), status: "canceled" }
    expect(unreserved(cancelled)).toEqual([])
    // A piece that came back stays fulfilled, and Medusa deleted its reservation as it shipped.
    const shipped = line("stole", { detail: { quantity: 2, fulfilled_quantity: 2 } })
    expect(unreserved(order(shipped))).toEqual([])
    expect(unreserved(order(shipped), reserved("stole", gone))).toEqual([])
    // An edit in Admin took it out of the order.
    const removed = line("stole", { detail: { quantity: 0, fulfilled_quantity: 0 } })
    expect(unreserved(order(removed), reserved("stole", gone))).toEqual([])
    const uncounted = { manage_inventory: false, inventory_items: [] }
    expect(unreserved(order(line("stole", { variant: uncounted })))).toEqual([])
    expect(unreserved(order(line("stole", { variant: null })))).toEqual([])
  })

  it("are the pieces whose reservation went and that weren't shipped, which once had one", () => {
    expect(unreserved(order(line("stole")), reserved("stole", gone))).toEqual([["stole", false]])
    // Its parcel was cancelled, and Medusa reserved it again.
    const again = [reserved("stole", gone), reserved("stole")]
    expect(unreserved(order(line("stole")), ...again)).toEqual([])
  })

  it("are the pieces that too few are reserved of, by what is left to send", () => {
    const three = line("stole", { detail: { quantity: 3, fulfilled_quantity: 0 } })
    expect(unreserved(order(three), reserved("stole", { quantity: 3 }))).toEqual([])
    expect(unreserved(order(three), reserved("stole", { quantity: 2 }))).toEqual([["stole", false]])
    const inPart = line("stole", { detail: { quantity: 3, fulfilled_quantity: 2 } })
    expect(unreserved(order(inPart), reserved("stole", { quantity: 1 }))).toEqual([])
    const beads = { inventory_item_id: "iitem_stole", required_quantity: 4 }
    const set = line("stole", { variant: { manage_inventory: true, inventory_items: [beads] } })
    expect(unreserved(order(set), reserved("stole", { quantity: 4 }))).toEqual([])
    expect(unreserved(order(set), reserved("stole", { quantity: 3 }))).toEqual([["stole", false]])
  })

  it("aren't a piece reserved under another inventory item than its variant has now, which Medusa ships", () => {
    const before = reserved("stole", { inventory_item_id: "iitem_before" })
    expect(unreserved(order(line("stole")), before)).toEqual([])
  })
})
