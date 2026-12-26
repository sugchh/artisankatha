import { describe, expect, it } from "vitest"

import { OrderViewResponse } from "./order-view"

const view = {
  display_id: 1042,
  placed_at: "2026-10-03T09:02:00.000Z",
  email: "asha@example.com",
  stage: "placed",
  payment_method: "razorpay",
  cod_confirmed_at: null,
  items: [
    {
      title: "Kantha stole, indigo",
      option: null,
      handle: "kantha-stole-indigo",
      quantity: 1,
      unit_paise: 320_000,
      total_paise: 320_000,
      image: { url: "https://media.example/stole.webp", alt: "The stole spread out" },
      included: ["One stole."],
      made_to_order: false,
      returnable: true,
    },
  ],
  address: {
    first_name: "Asha",
    last_name: "Sen",
    address_1: "12 Lake Road",
    address_2: "Southern Avenue",
    landmark: null,
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
    phone: "+919876543210",
  },
  totals: { subtotal_paise: 320_000, discount_paise: 0, delivery_paise: 0, total_paise: 320_000 },
  promise: {
    dispatch_by: "2026-10-05",
    window_start: "2026-10-07",
    window_end: "2026-10-11",
    computed_at: "2026-10-03T09:00:00.000Z",
  },
  steps: [
    { step: "placed", state: "done", done_on: "2026-10-03", expected: null },
    {
      step: "packed",
      state: "current",
      done_on: null,
      expected: { from: "2026-10-05", to: "2026-10-05" },
    },
    {
      step: "shipped",
      state: "upcoming",
      done_on: null,
      expected: { from: "2026-10-05", to: "2026-10-05" },
    },
    {
      step: "delivered",
      state: "upcoming",
      done_on: null,
      expected: { from: "2026-10-07", to: "2026-10-11" },
    },
  ],
  parcel: null,
  invoice: null,
  refunds: [],
}

// The order once the operator has pressed Create shipment and the courier
// has scanned the parcel: packed on the day the label was ready, on its way
// from the day of the first scan, the courier's last status, and the invoice.
const shipped = {
  ...view,
  stage: "shipped",
  steps: [
    { step: "placed", state: "done", done_on: "2026-10-03", expected: null },
    { step: "packed", state: "done", done_on: "2026-10-05", expected: null },
    { step: "shipped", state: "done", done_on: "2026-10-05", expected: null },
    {
      step: "delivered",
      state: "current",
      done_on: null,
      expected: { from: "2026-10-07", to: "2026-10-11" },
    },
  ],
  parcel: {
    awb: "123456789012",
    tracking_url: "https://shiprocket.co/tracking/123456789012",
    last_status: { label: "IN TRANSIT", at: "2026-10-06T03:10:00.000Z" },
  },
  invoice: { number: "AK/26-27/000123", issued_at: "2026-10-05T04:30:00.000Z", status: "issued" },
}

// A cash-on-delivery order's steps: the phone confirmation between placed
// and packed, current until the operator records the call, then done on
// the day it was made, with packed current.
const codSteps = (confirmedOn: string | null) => [
  { step: "placed", state: "done", done_on: "2026-10-03", expected: null },
  {
    step: "confirmed",
    state: confirmedOn ? "done" : "current",
    done_on: confirmedOn,
    expected: null,
  },
  ...view.steps
    .slice(1)
    .map((step) =>
      step.step === "packed" ? { ...step, state: confirmedOn ? "current" : "upcoming" } : step
    ),
]

describe("OrderViewResponse", () => {
  it("accepts a prepaid order with its pieces, address, sums, frozen promise and the steps it is expected on", () => {
    expect(OrderViewResponse.parse(view)).toEqual(view)
  })

  it("accepts a cash-on-delivery order before the phone confirmation, with no confirmation time and the call as the current step", () => {
    const cod = { ...view, payment_method: "cod", steps: codSteps(null) }
    expect(OrderViewResponse.parse(cod)).toEqual(cod)
  })

  it("accepts a cash-on-delivery order after the phone confirmation, with its time and the call done on its day", () => {
    const cod = {
      ...view,
      payment_method: "cod",
      cod_confirmed_at: "2026-10-04T06:30:00.000Z",
      steps: codSteps("2026-10-04"),
    }
    expect(OrderViewResponse.parse(cod)).toEqual(cod)
  })

  it("accepts an order whose courier gave no promise, its steps with no expected date", () => {
    const steps = view.steps.map((step) => ({ ...step, expected: null }))
    expect(
      OrderViewResponse.parse({ ...view, payment_method: "cod", promise: null, steps })
    ).toMatchObject({ promise: null, steps })
  })

  it("accepts an order on its way: the parcel with its AWB, tracking page and the courier's last status, the invoice, and the fulfilment's days on the steps", () => {
    expect(OrderViewResponse.parse(shipped)).toEqual(shipped)
  })

  it("accepts a parcel the courier has not scanned yet, and a cancelled invoice", () => {
    const parcel = { ...shipped.parcel, last_status: null }
    const invoice = { ...shipped.invoice, status: "cancelled" }
    expect(OrderViewResponse.parse({ ...shipped, parcel, invoice })).toMatchObject({
      parcel,
      invoice,
    })
  })

  it("refuses a parcel whose tracking page is no URL, an invoice of another standing, and an order with neither named", () => {
    expect(
      OrderViewResponse.safeParse({
        ...shipped,
        parcel: { ...shipped.parcel, tracking_url: "shiprocket.co/tracking/1" },
      }).success
    ).toBe(false)
    expect(
      OrderViewResponse.safeParse({
        ...shipped,
        invoice: { ...shipped.invoice, status: "skipped" },
      }).success
    ).toBe(false)
    const bare = Object.fromEntries(
      Object.entries(view).filter(([key]) => key !== "parcel" && key !== "invoice")
    )
    expect(OrderViewResponse.safeParse(bare).success).toBe(false)
  })

  it("accepts each refund of an order with its amount and the day it started, oldest first, the total still what was charged", () => {
    const refunds = [
      { amount_paise: 10_000, started_on: "2026-10-20" },
      { amount_paise: 310_000, started_on: "2026-10-31" },
    ]
    expect(OrderViewResponse.parse({ ...shipped, stage: "cancelled", refunds })).toMatchObject({
      totals: { total_paise: 320_000 },
      refunds,
    })
  })

  it("refuses a refund of nothing, of a fractional sum, or whose day is not a date", () => {
    for (const refund of [
      { amount_paise: 0, started_on: "2026-10-31" },
      { amount_paise: 100.5, started_on: "2026-10-31" },
      { amount_paise: 10_000, started_on: "2026-10-31T06:30:00.000Z" },
    ]) {
      expect(OrderViewResponse.safeParse({ ...view, refunds: [refund] }).success).toBe(false)
    }
  })

  // The store's own (ADR 0191).
  it("accepts what a cancelled order still owes the shopper, and never nought or a fraction of a paisa", () => {
    const cancelled = { ...view, stage: "cancelled" }
    expect(OrderViewResponse.parse(cancelled)).not.toHaveProperty("refund_owed_paise")
    expect(OrderViewResponse.parse({ ...cancelled, refund_owed_paise: 159_800 })).toMatchObject({
      refund_owed_paise: 159_800,
    })
    for (const refund_owed_paise of [0, -100, 100.5]) {
      expect(OrderViewResponse.safeParse({ ...cancelled, refund_owed_paise }).success).toBe(false)
    }
  })

  // The store's own (ADR 0205).
  it("accepts what had gone back before the order was cancelled, and never nought or a fraction of a paisa", () => {
    const cancelled = { ...view, stage: "cancelled" }
    expect(OrderViewResponse.parse(cancelled)).not.toHaveProperty("refund_earlier_paise")
    expect(OrderViewResponse.parse({ ...cancelled, refund_earlier_paise: 25_000 })).toMatchObject({
      refund_earlier_paise: 25_000,
    })
    for (const refund_earlier_paise of [0, -100, 100.5]) {
      expect(OrderViewResponse.safeParse({ ...cancelled, refund_earlier_paise }).success).toBe(
        false
      )
    }
  })

  // The store's own (ADR 0194).
  it("accepts what an edit changed since the order was paid, and never nought of it", () => {
    for (const name of ["taken_out_paise", "unpaid_paise"]) {
      const edited = (amount: number) => ({ ...view, totals: { ...view.totals, [name]: amount } })
      expect(OrderViewResponse.parse(edited(149_900)).totals).toMatchObject({ [name]: 149_900 })
      expect(OrderViewResponse.safeParse(edited(0)).success).toBe(false)
    }
  })

  // The store's own (ADR 0191): the part of an order paid online that the shopper had sent by UPI.
  it("accepts what comes back by UPI of an order paid online, nought once it went, and which refund did", () => {
    const refunds = [{ amount_paise: 149_900, started_on: "2026-10-20", by_upi: true }]
    const cancelled = { ...view, stage: "cancelled", refunds }
    expect(OrderViewResponse.parse(cancelled)).toMatchObject({ refunds })
    expect(OrderViewResponse.parse(cancelled)).not.toHaveProperty("refund_by_upi_paise")
    for (const [refund_by_upi_paise, taken] of [
      [149_900, true],
      [0, true],
      [-1, false],
      [0.5, false],
    ] as const) {
      const read = OrderViewResponse.safeParse({ ...cancelled, refund_by_upi_paise })
      expect(read.success).toBe(taken)
      if (read.success) expect(read.data).toMatchObject({ refund_by_upi_paise })
    }
  })

  // The store's own (ADR 0193), in the owner's words: a crash can cost an order its confirmation.
  it("says that an order's confirmation is still to come, or that none comes, and nothing once it went", () => {
    expect(OrderViewResponse.parse(view)).not.toHaveProperty("confirmation")
    for (const confirmation of ["soon", "none"]) {
      expect(OrderViewResponse.parse({ ...view, confirmation })).toMatchObject({ confirmation })
    }
    expect(OrderViewResponse.safeParse({ ...view, confirmation: "sent" }).success).toBe(false)
  })

  it("marks a made-to-order piece, and one that cannot come back for a change of mind", () => {
    const items = [{ ...view.items[0]!, made_to_order: true, returnable: false }]
    expect(OrderViewResponse.parse({ ...view, items }).items[0]).toMatchObject({
      made_to_order: true,
      returnable: false,
    })
  })

  it("refuses an order with no pieces, an unknown stage or step, a fractional sum and a confirmation time that is not an instant", () => {
    expect(OrderViewResponse.safeParse({ ...view, items: [] }).success).toBe(false)
    expect(OrderViewResponse.safeParse({ ...view, stage: "lost" }).success).toBe(false)
    expect(
      OrderViewResponse.safeParse({
        ...view,
        steps: [
          ...view.steps,
          { step: "returned", state: "upcoming", done_on: null, expected: null },
        ],
      }).success
    ).toBe(false)
    expect(
      OrderViewResponse.safeParse({ ...view, totals: { ...view.totals, total_paise: 3200.5 } })
        .success
    ).toBe(false)
    expect(OrderViewResponse.safeParse({ ...view, cod_confirmed_at: "2026-10-04" }).success).toBe(
      false
    )
  })
})
