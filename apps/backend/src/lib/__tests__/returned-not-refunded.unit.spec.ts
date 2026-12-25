import { CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"

import type { ParcelShipmentRow } from "../../modules/logistics/shipping"
import { owedForReturned, type ReturnedOrder } from "../returned-not-refunded"

// What an order's shopper waits for once a parcel of it is back in the warehouse (ADR 0206), in the
// states that parcel-back.spec.ts doesn't bring about. Amounts of rows are rupees, answers paise.

const PLACED = "2026-12-20T09:00:00.000Z"

const paid = (amount: number, back = 0, provider_id: string = RAZORPAY) => ({
  ...{ provider_id, data: {}, captures: [{ amount }] },
  refunds: back > 0 ? [{ amount: back, status: "succeeded", created_at: PLACED }] : [],
})
const parcel = (id: string, canceled_at: string | null = null) => ({
  ...{ id, canceled_at, created_at: PLACED },
})
const shipment = (fulfillment_id: string, stage: ParcelShipmentRow["stage"]) =>
  ({ fulfillment_id, awb: null, stage }) as ParcelShipmentRow
const order = (
  payments: ReturnType<typeof paid>[],
  over: Partial<ReturnedOrder> = {}
): ReturnedOrder => ({
  ...{ status: "pending", created_at: PLACED, metadata: null, fulfillments: [parcel("ful_1")] },
  payment_collections: [{ payments }],
  ...over,
})
const BACK = [shipment("ful_1", "rto")]

describe("owedForReturned", () => {
  it("is all that is left of what was paid online once every parcel is back, but for what was marked as paid", () => {
    expect(owedForReturned(order([paid(1598, 500)]), BACK)).toBe(109_800)
    const added = paid(1499, 0, "pp_system_default")
    expect(owedForReturned(order([paid(1598, 500), added]), BACK)).toBe(109_800)
    expect(owedForReturned(order([paid(1598, 1597.5)]), BACK)).toBe(0)
  })

  it("is nothing for an order that was cancelled, or paid in cash, or made in Admin", () => {
    expect(owedForReturned(order([paid(1598)], { status: "canceled" }), BACK)).toBe(0)
    expect(owedForReturned(order([paid(1598, 0, CASH_ON_DELIVERY)]), BACK)).toBe(0)
    expect(owedForReturned(order([paid(1598, 0, "pp_system_default")]), BACK)).toBe(0)
  })

  it("is nothing while no parcel that stands is back", () => {
    expect(owedForReturned(order([paid(1598)]), [shipment("ful_1", "label_ready")])).toBe(0)
    const cancelled = { fulfillments: [parcel("ful_1", PLACED)] }
    expect(owedForReturned(order([paid(1598)], cancelled), BACK)).toBe(0)
    expect(owedForReturned(order([paid(1598)], { fulfillments: [] }), BACK)).toBe(0)
  })

  it("is what Medusa says is owed while another parcel isn't back, from Razorpay's least refund on", () => {
    const beside = (pending_difference: number) =>
      order([paid(2998)], {
        fulfillments: [parcel("ful_1"), parcel("ful_2")],
        summary: { pending_difference },
      })
    expect(owedForReturned(beside(-1499), BACK)).toBe(149_900)
    expect(owedForReturned(beside(-1), BACK)).toBe(100)
    expect(owedForReturned(beside(-0.99), BACK)).toBe(0)
    expect(owedForReturned(beside(0), BACK)).toBe(0)
    expect(owedForReturned(beside(-1499), [...BACK, shipment("ful_2", "rto")])).toBe(299_800)
  })
})
