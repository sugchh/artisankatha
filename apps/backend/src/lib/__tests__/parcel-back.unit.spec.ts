import { parcelBack, type OrderOfParcels, type ReturnOfOrder } from "../parcel-back"

// What an order has still to take in of the parcels that the courier brought back (ADR 0171).

/** A line of so many pieces that left, and what returns have of them. */
const line = (id: string, fulfilled: number, returned: object = {}) => ({
  ...{ id, detail: { fulfilled_quantity: fulfilled, ...returned } },
})
/** A parcel with so many pieces of each line. */
const parcel = (id: string, pieces: Record<string, number>, changes: object = {}) => ({
  ...{ id, canceled_at: null, data: {}, ...changes },
  items: Object.entries(pieces).map(([line_item_id, quantity]) => ({ line_item_id, quantity })),
})
const shipment = (fulfillment_id: string, stage: "rto" | "label_ready" = "rto") => ({
  ...{ stage, fulfillment_id, awb: null },
})
const returned = (
  pieces: Record<string, number>,
  status = "requested",
  reason: string | null = "rto"
): ReturnOfOrder => ({
  ...{ id: "return_1", status, canceled_at: null },
  items: Object.entries(pieces).map(([item_id, quantity]) => ({
    ...{ item_id, quantity, reason: reason ? { value: reason } : null },
  })),
})
const order = (
  items: ReturnType<typeof line>[],
  fulfillments: ReturnType<typeof parcel>[],
  status = "pending"
): OrderOfParcels => ({ status, items, fulfillments })

describe("the pieces of a parcel that came back", () => {
  it("are all of its own, each line's, until a return has them", () => {
    const back = order([line("a", 2), line("b", 1)], [parcel("ful_1", { a: 2, b: 1 })])
    expect(parcelBack(back, [shipment("ful_1")], [])).toEqual({
      return_id: null,
      pieces: [
        { id: "a", quantity: 2 },
        { id: "b", quantity: 1 },
      ],
    })
  })

  it("are none of a parcel that is on its way, that was cancelled, or of a cancelled order", () => {
    const [items, parcels] = [[line("a", 1)], [parcel("ful_1", { a: 1 })]]
    expect(parcelBack(order(items, parcels), [shipment("ful_1", "label_ready")], [])).toBeNull()
    expect(parcelBack(order(items, parcels), [], [])).toBeNull()
    const cancelled = [parcel("ful_1", { a: 1 }, { canceled_at: "2026-12-24T06:00:00Z" })]
    expect(parcelBack(order(items, cancelled), [shipment("ful_1")], [])).toBeNull()
    expect(parcelBack(order(items, parcels, "canceled"), [shipment("ful_1")], [])).toBeNull()
  })

  it("leave out those of a parcel of the same order that was delivered, and what its shopper sends back", () => {
    const two = [parcel("ful_1", { a: 1 }), parcel("ful_2", { a: 1 })]
    const rows = [shipment("ful_1"), shipment("ful_2", "label_ready")]
    const one = { return_id: null, pieces: [{ id: "a", quantity: 1 }] }
    expect(parcelBack(order([line("a", 2)], two), rows, [])).toEqual(one)
    // The other piece is asked back for another reason, or was received for it.
    const asked = line("a", 2, { return_requested_quantity: 1 })
    expect(parcelBack(order([asked], two), rows, [returned({ a: 1 }, "requested", null)])).toEqual(
      one
    )
    // This parcel's piece was received, and the other shopper's piece hasn't come back.
    const here = line("a", 2, { return_received_quantity: 1 })
    expect(parcelBack(order([here], two), rows, [returned({ a: 1 }, "received")])).toBeNull()
  })

  it("wait in the return that a press opened, and in it alone what isn't received yet", () => {
    const parcels = [parcel("ful_1", { a: 3 })]
    const asked = line("a", 3, { return_requested_quantity: 3 })
    expect(parcelBack(order([asked], parcels), [shipment("ful_1")], [returned({ a: 3 })])).toEqual({
      ...{ return_id: "return_1", pieces: [{ id: "a", quantity: 3 }] },
    })
    const some = line("a", 3, {
      ...{
        return_requested_quantity: 1,
        return_received_quantity: 1,
        return_dismissed_quantity: 1,
      },
    })
    expect(
      parcelBack(
        order([some], parcels),
        [shipment("ful_1")],
        [returned({ a: 3 }, "partially_received")]
      )
    ).toEqual({ return_id: "return_1", pieces: [{ id: "a", quantity: 1 }] })
  })

  it("are none once they were received, whole or damaged, and all again when their return was cancelled", () => {
    const parcels = [parcel("ful_1", { a: 2 })]
    const done = line("a", 2, { return_received_quantity: 1, return_dismissed_quantity: 1 })
    const rows = [shipment("ful_1")]
    expect(parcelBack(order([done], parcels), rows, [returned({ a: 2 }, "received")])).toBeNull()
    const cancelled = { ...returned({ a: 2 }), canceled_at: "2026-12-24T06:00:00Z" }
    const all = { return_id: null, pieces: [{ id: "a", quantity: 2 }] }
    expect(parcelBack(order([line("a", 2)], parcels), rows, [cancelled])).toEqual(all)
    // One that was begun and never confirmed has asked nothing back.
    expect(parcelBack(order([line("a", 2)], parcels), rows, [returned({ a: 2 }, "open")])).toEqual(
      all
    )
  })
})
