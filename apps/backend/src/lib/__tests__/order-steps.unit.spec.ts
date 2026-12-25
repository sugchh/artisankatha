import { orderStage, orderSteps } from "../order-view"

// The order timeline's steps (05 §7.28; ADR-140, ADR-176), as the order view
// answers them: placed on its IST day; for cash on delivery, the phone
// confirmation, current until the operator records it and then done on its
// IST day; packed, on its way and at your door expected by the frozen
// promise's dispatch date and window until the fulfilment's dates mark them
// done; the first step not done is the current one, and a cancelled order
// has none. The order's stage is read off the same fulfilment.

const PROMISE = {
  dispatch_by: "2026-10-08",
  window_start: "2026-10-10",
  window_end: "2026-10-12",
  computed_at: "2026-10-06T04:30:00.000Z",
}
// 01:30 on 7 October in India, still 6 October in UTC.
const PLACED_AT = "2026-10-06T20:00:00.000Z"

type Facts = Parameters<typeof orderSteps>[0]
type Dates = Parameters<typeof orderSteps>[1]

const order = (over: Partial<Facts & Dates> = {}) => {
  const { packed_at = null, shipped_at = null, delivered_at = null, ...facts } = over
  return orderSteps(
    {
      placed_at: PLACED_AT,
      payment_method: "razorpay",
      cod_confirmed_at: null,
      stage: "placed",
      promise: PROMISE,
      ...facts,
    },
    { packed_at, shipped_at, delivered_at }
  )
}

describe("orderSteps", () => {
  it("walks an order paid online through four steps: placed on its Indian day, packing current, each step after it expected by the promise", () => {
    expect(order()).toEqual([
      { step: "placed", state: "done", done_on: "2026-10-07", expected: null },
      {
        step: "packed",
        state: "current",
        done_on: null,
        expected: { from: "2026-10-08", to: "2026-10-08" },
      },
      {
        step: "shipped",
        state: "upcoming",
        done_on: null,
        expected: { from: "2026-10-08", to: "2026-10-08" },
      },
      {
        step: "delivered",
        state: "upcoming",
        done_on: null,
        expected: { from: "2026-10-10", to: "2026-10-12" },
      },
    ])
  })

  it("puts the phone confirmation of cash on delivery before packing, current until the operator records the call", () => {
    const steps = order({ payment_method: "cod" })
    expect(steps.map(({ step, state }) => [step, state])).toEqual([
      ["placed", "done"],
      ["confirmed", "current"],
      ["packed", "upcoming"],
      ["shipped", "upcoming"],
      ["delivered", "upcoming"],
    ])
    expect(steps[1]).toEqual({ step: "confirmed", state: "current", done_on: null, expected: null })
  })

  it("marks the call done on its Indian day once recorded, and moves the current step to packing", () => {
    // 00:15 on 8 October in India.
    const steps = order({ payment_method: "cod", cod_confirmed_at: "2026-10-07T18:45:00.000Z" })
    expect(steps[1]).toEqual({
      step: "confirmed",
      state: "done",
      done_on: "2026-10-08",
      expected: null,
    })
    expect(steps[2]).toMatchObject({ step: "packed", state: "current" })
  })

  it("expects nothing by a date when the courier gave no promise", () => {
    expect(order({ promise: null }).map((step) => step.expected)).toEqual([null, null, null, null])
  })

  it("has no current step once the order is cancelled", () => {
    expect(order({ stage: "cancelled" }).map((step) => step.state)).toEqual([
      "done",
      "upcoming",
      "upcoming",
      "upcoming",
    ])
  })

  // The store's own (ADR 0206).
  it("has no current step for a parcel that comes back or is back", () => {
    for (const stage of ["returning", "returned"] as const) {
      const steps = order({ stage, packed_at: "2026-10-08T06:00:00.000Z" })
      expect(steps.map((step) => step.state)).toEqual(["done", "done", "upcoming", "upcoming"])
    }
  })

  // The fulfilment's dates (ADR-176): packed on the Indian day the label was
  // ready and Medusa took the fulfilment, on its way from the courier's first
  // scan, at your door from the delivery; a done step keeps no expected date.
  it("marks packed done on the day the fulfilment was made, with on its way current", () => {
    // 23:30 on 8 October in India, still 8 October in UTC.
    const steps = order({ stage: "packed", packed_at: "2026-10-08T18:00:00.000Z" })
    expect(steps[1]).toEqual({
      step: "packed",
      state: "done",
      done_on: "2026-10-08",
      expected: null,
    })
    expect(steps[2]).toMatchObject({ step: "shipped", state: "current" })
  })

  it("marks on its way done from the first scan, with at your door current and still expected by the window", () => {
    const steps = order({
      stage: "shipped",
      packed_at: "2026-10-08T06:00:00.000Z",
      shipped_at: "2026-10-09T04:30:00.000Z",
    })
    expect(steps.slice(1)).toEqual([
      { step: "packed", state: "done", done_on: "2026-10-08", expected: null },
      { step: "shipped", state: "done", done_on: "2026-10-09", expected: null },
      {
        step: "delivered",
        state: "current",
        done_on: null,
        expected: { from: "2026-10-10", to: "2026-10-12" },
      },
    ])
  })

  it("marks every step done once delivered, a parcel the courier never scanned included, so the operator's own Mark as delivered reads as delivered", () => {
    const steps = order({
      stage: "delivered",
      packed_at: "2026-10-08T06:00:00.000Z",
      shipped_at: null,
      delivered_at: "2026-10-11T09:15:00.000Z",
    })
    expect(steps.map(({ step, state, done_on }) => [step, state, done_on])).toEqual([
      ["placed", "done", "2026-10-07"],
      ["packed", "done", "2026-10-08"],
      ["shipped", "done", null],
      ["delivered", "done", "2026-10-11"],
    ])
    expect(steps.every((step) => step.expected === null)).toBe(true)
  })
})

describe("orderStage", () => {
  const stage = (fulfilment: Parameters<typeof orderStage>[1]) =>
    orderStage({ status: "pending" }, fulfilment)

  it("reads the order's stage off its fulfilment: placed without one, then packed, shipped and delivered by its dates", () => {
    expect(stage(null)).toBe("placed")
    expect(
      stage({ created_at: "2026-10-08T06:00:00.000Z", shipped_at: null, delivered_at: null })
    ).toBe("packed")
    expect(
      stage({
        created_at: "2026-10-08T06:00:00.000Z",
        shipped_at: "2026-10-09T04:30:00.000Z",
        delivered_at: null,
      })
    ).toBe("shipped")
    expect(
      stage({
        created_at: "2026-10-08T06:00:00.000Z",
        shipped_at: null,
        delivered_at: "2026-10-11T09:15:00.000Z",
      })
    ).toBe("delivered")
  })

  it("is cancelled once the operator cancels the order, whatever its fulfilment held", () => {
    expect(
      orderStage(
        { status: "canceled" },
        { created_at: "2026-10-08T06:00:00.000Z", shipped_at: null, delivered_at: null }
      )
    ).toBe("cancelled")
  })
})
