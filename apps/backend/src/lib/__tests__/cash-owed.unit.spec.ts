import { cashNotRecorded } from "../cash-owed"

// The cash that an order edited before its parcel still has to record (ADR 0171): Medusa cancelled the
// payment it was placed with, and Create shipment opened another for what the courier collects.

const cash = (id: string, changes: object = {}) => ({
  ...{ id, provider_id: "pp_cod_cod", captured_at: null, canceled_at: null, ...changes },
})
const cancelled = { canceled_at: "2026-12-23T06:00:00.000Z" }
const captured = { captured_at: "2026-12-24T06:00:00.000Z" }

const owed = (payments: ReturnType<typeof cash>[], recorded = false) =>
  cashNotRecorded({
    payment_collections: payments.map((payment) => ({ payments: [payment] })),
    transactions: recorded ? [{ reference: "capture" }] : [],
  }).map(({ id }) => id)

describe("the cash of an order edited before its parcel", () => {
  it("is owed on the payment opened for the parcel alone, until it is recorded", () => {
    const edited = cash("pay_1", cancelled)
    expect(owed([edited, cash("pay_2")])).toEqual(["pay_2"])
    expect(owed([edited, edited, cash("pay_2")])).toEqual(["pay_2"])
    // The first try stopped between the capture and the order's transaction.
    expect(owed([edited, cash("pay_2", captured)])).toEqual(["pay_2"])
    expect(owed([edited, cash("pay_2", captured)], true)).toEqual([])
  })

  it("is still owed once a return cancelled that payment too, so that the operator hears of it", () => {
    expect(owed([cash("pay_1", cancelled), cash("pay_2", cancelled)])).toEqual(["pay_1", "pay_2"])
  })
})
