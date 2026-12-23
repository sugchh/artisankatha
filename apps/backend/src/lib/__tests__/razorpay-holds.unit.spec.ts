import { unknownRefunds } from "../razorpay-holds"
import type { RefundRow } from "../refund-work"

// What Razorpay has given back of a payment and the store's rows don't say (ADR 0171): its parcel would
// leave as Prepaid with less than the order's price held for it. A refund that the store asked for is
// known by its receipt, and one from the dashboard has none (ADR 0170).

type Status = "pending" | "processed" | "failed"

const at = "2026-12-23T06:00:00.000Z"
const row = (id: string, amount: number, status = "succeeded"): RefundRow => ({
  ...{ id, amount, status, created_at: at, updated_at: at },
})
const refund = (receipt: string | null, amount: number, status: Status = "processed") => ({
  ...{ id: `rfnd_${receipt ?? amount}${status}`, payment_id: "pay_1" },
  ...{ amount, receipt, status, utr_or_arn: null },
})
type Refund = ReturnType<typeof refund>

describe("unknownRefunds", () => {
  const unknown = (refunds: RefundRow[] | null, held: Refund[], data?: object) =>
    unknownRefunds({ refunds, data, captures: [{ id: "capt_1", amount: 1598 }] }, held)

  it("is nothing while each refund on Razorpay's list is one of the rows", () => {
    expect(unknown(null, [])).toBe(0)
    expect(
      unknown([row("A", 500), row("B", 200)], [refund("B", 20_000), refund("A", 50_000, "pending")])
    ).toBe(0)
    // Asked for, and Razorpay hasn't it yet; or taken, and failed after that; or sent again since.
    expect(unknown([row("A", 500, "pending")], [])).toBe(0)
    expect(unknown([row("A", 500)], [refund("A", 50_000, "failed")])).toBe(0)
    expect(unknown([row("A", 500)], [refund("A", 50_000, "failed"), refund("A_2", 50_000)])).toBe(0)
    // A row has the fractions of a paisa that a discount leaves.
    expect(unknown([row("A", 1148.125)], [refund("A", 114_812)])).toBe(0)
  })

  it("is what the list has beyond them, whole or in part", () => {
    expect(unknown([], [refund(null, 159_800)])).toBe(159_800)
    expect(unknown([row("A", 500)], [refund("A", 50_000), refund(null, 109_800, "pending")])).toBe(
      109_800
    )
    expect(unknown([row("A", 500, "failed")], [refund("A", 50_000)])).toBe(50_000)
  })

  it("knows one from the dashboard in place of a failed one, and no other beside a failed one", () => {
    const failed = refund("A", 50_000, "failed")
    expect(unknown([row("A", 500)], [failed, refund(null, 50_000)])).toBe(0)
    // Once it is written down, the payment's data has it under the failed one's receipt.
    const taken = refund(null, 50_000)
    const { id: refund_id, amount, status, utr_or_arn } = taken
    const refunds = [{ refund_id, receipt: "A", amount, status, utr_or_arn }]
    expect(unknown([row("A", 500)], [failed, taken, refund(null, 20_000)], { refunds })).toBe(
      20_000
    )
    // ₹300 is none of the failed one: that is still to go, and so the two are more than the rows say.
    expect(unknown([row("A", 500)], [failed, refund(null, 30_000)])).toBe(30_000)
    // Everything given back there: the failed one is in it, and the rest isn't on the rows.
    expect(unknown([row("A", 500)], [failed, refund(null, 159_800)])).toBe(109_800)
  })
})
