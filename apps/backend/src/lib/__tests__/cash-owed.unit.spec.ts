import { awaitsItsCash, cashNotRecorded } from "../cash-owed"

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

describe("whether an order's cash is still the courier's to collect", () => {
  const delivered_at = "2026-12-24T06:00:00.000Z"
  const parcel = (changes: object = {}) => ({
    ...{ id: "ful_1", canceled_at: null, delivered_at: null, data: {}, ...changes },
  })
  const shipment = (stage: "label_ready" | "rto", fulfillment_id = "ful_1") => ({
    ...{ stage, fulfillment_id, awb: null },
  })
  const awaits = (
    fulfillments: ReturnType<typeof parcel>[],
    shipments: ReturnType<typeof shipment>[] = [],
    payments: object[] = [cash("pay_1")]
  ) =>
    awaitsItsCash(
      { fulfillments, payment_collections: payments.map((one) => ({ payments: [one as never] })) },
      shipments
    )

  it("is so until a parcel of it is delivered, booked or not, and no longer after", () => {
    expect(awaits([])).toBe(true)
    expect(awaits([parcel()], [shipment("label_ready")])).toBe(true)
    expect(awaits([parcel({ delivered_at })], [shipment("label_ready")])).toBe(false)
    // One fulfilled in Admin before the store booked parcels has no shipment.
    expect(awaits([parcel({ delivered_at })])).toBe(false)
  })

  it("is not so once one of two parcels is delivered, since the courier collects the whole with it", () => {
    const second = parcel({ id: "ful_2" })
    expect(awaits([parcel({ delivered_at }), second])).toBe(false)
  })

  it("is so of a parcel that came back to origin, though a scan said delivered before, or that was cancelled", () => {
    expect(awaits([parcel()], [shipment("rto")])).toBe(true)
    expect(awaits([parcel({ delivered_at })], [shipment("rto")])).toBe(true)
    expect(awaits([parcel({ delivered_at, canceled_at: delivered_at })])).toBe(true)
    // The parcel after it was delivered.
    const again = parcel({ id: "ful_2", delivered_at })
    expect(awaits([parcel({ delivered_at }), again], [shipment("rto")])).toBe(false)
  })

  it("is so of an order edited since, whose cash payment Medusa cancelled", () => {
    expect(awaits([], [], [cash("pay_1", cancelled)])).toBe(true)
  })

  it("is never so of an order paid online, whatever an edit added to it, or of one made in Admin", () => {
    const online = cash("pay_1", { provider_id: "pp_razorpay_razorpay" })
    expect(awaits([], [], [online])).toBe(false)
    expect(awaits([], [], [online, cash("pay_2")])).toBe(false)
    expect(awaits([], [], [])).toBe(false)
    expect(awaits([], [], [cash("pay_1", { provider_id: "pp_system_default" })])).toBe(false)
  })
})
