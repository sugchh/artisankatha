import { unknownRefunds } from "../razorpay-holds"

// What Razorpay has given back of a payment and the store's rows don't say (ADR 0171): its parcel would
// leave as Prepaid with less than the order's price held for it.

const row = (amount: number, status = "succeeded") => ({ amount, status })
const refund = (amount: number, status: "pending" | "processed" | "failed" = "processed") => ({
  amount,
  status,
})

describe("unknownRefunds", () => {
  const unknown = (rows: ReturnType<typeof row>[] | null, held: ReturnType<typeof refund>[]) =>
    unknownRefunds({ refunds: rows }, held)

  it("is nothing while Razorpay's list has no more than the rows", () => {
    expect(unknown(null, [])).toBe(0)
    expect(unknown([row(500), row(200)], [refund(20_000), refund(50_000, "pending")])).toBe(0)
    // Asked for, and Razorpay hasn't it yet; or taken, and failed after that.
    expect(unknown([row(500, "pending")], [])).toBe(0)
    expect(unknown([row(500)], [refund(50_000, "failed")])).toBe(0)
    expect(unknown([row(500)], [refund(50_000, "failed"), refund(50_000)])).toBe(0)
  })

  it("is what the list has beyond them, whole or in part", () => {
    expect(unknown([], [refund(159_800)])).toBe(159_800)
    expect(unknown([row(500)], [refund(50_000), refund(109_800, "pending")])).toBe(109_800)
    expect(unknown([row(500, "failed")], [refund(50_000)])).toBe(50_000)
  })

  it("takes a paisa between the two for a rounding", () => {
    expect(unknown([row(1148.125)], [refund(114_812)])).toBe(0)
    expect(unknown([row(1148.12)], [refund(114_813)])).toBe(0)
    expect(unknown([row(1148.12)], [refund(114_814)])).toBe(2)
  })
})
