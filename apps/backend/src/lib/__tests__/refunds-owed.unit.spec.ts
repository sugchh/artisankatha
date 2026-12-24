import { leftOf, refundInPaise, refundOwed, wentAfter } from "../refunds-owed"

// What a cancelled order still owes the shopper (ADR 0191), from its payments' rows, in rupees.

const refund = (amount: number, status = "succeeded") => ({ amount, status })
const paid = (amount: number, ...refunds: ReturnType<typeof refund>[]) => ({
  captures: [{ amount }],
  refunds,
})

describe("refundOwed", () => {
  it("is what a cancelled order's payments took and haven't given back, and nought for any other", () => {
    const one = paid(1598, refund(500))
    expect(refundOwed("canceled", [one])).toBe(109_800)
    expect(refundOwed("canceled", [one, paid(1499)])).toBe(259_700)
    expect(refundOwed("canceled", [paid(1598, refund(500), refund(1098))])).toBe(0)
    expect(refundOwed("pending", [one])).toBe(0)
    expect(refundOwed("canceled", [{ captures: [], refunds: null }])).toBe(0)
    expect(refundOwed("canceled", [])).toBe(0)
  })

  it("still counts what nobody answered for, and what Razorpay refused", () => {
    expect(refundOwed("canceled", [paid(1598, refund(500, "pending"))])).toBe(159_800)
    expect(refundOwed("canceled", [paid(1598, refund(1598, "failed"))])).toBe(159_800)
  })

  it("doesn't count what the fractions of a paisa in a total leave", () => {
    const one = paid(3686.4331, refund(1000.005), refund(2686.42))
    expect(refundOwed("canceled", [one])).toBe(0)
    expect(leftOf(paid(100, refund(150)))).toBe(0)
  })
})

describe("wentAfter", () => {
  it("tells a refund that went after its order was cancelled from one that went with it", () => {
    const cancelledAt = "2026-12-23T06:00:00.000Z"
    const went = (updated_at?: string) => wentAfter({ updated_at }, cancelledAt)
    expect(went("2026-12-23T06:00:00.001Z")).toBe(true)
    expect(went("2026-12-23T06:00:00.000Z")).toBe(false)
    expect(went("2026-12-23T05:59:59.000Z")).toBe(false)
    expect(went()).toBe(false)
    expect(wentAfter({ updated_at: "2026-12-23T06:00:00.001Z" }, null)).toBe(false)
  })
})

// The store's own (ADR 0194): Medusa offers a third of ₹4,397 as 1465.6666666666667, three times.
describe("refundInPaise", () => {
  it("is whole paise, and the last part is what the payment has left", () => {
    const third = 4397 / 3
    expect(refundInPaise(third, paid(4397))).toBe(1465.67)
    expect(refundInPaise(third, paid(4397, refund(1465.67)))).toBe(1465.67)
    expect(refundInPaise(third, paid(4397, refund(1465.67), refund(1465.67)))).toBe(1465.66)
  })

  it("gives what it was asked for when that is less than what is left, or more than a rounding beyond it", () => {
    expect(refundInPaise(500, paid(4397))).toBe(500)
    // Razorpay says no to that one, in its own words.
    expect(refundInPaise(4400, paid(4397))).toBe(4400)
    expect(refundInPaise(100, paid(4397, refund(4396.5)))).toBe(100)
  })
})
