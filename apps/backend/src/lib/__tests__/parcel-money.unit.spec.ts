import type { Paise } from "@artisankatha/shared"

import {
  collectedPaise,
  heldPaise,
  parcelRefusal,
  waitingPaise,
  type HeldPayment,
  type ParcelMoney,
} from "../parcel-money"

// What the store holds of an order, and whether its parcel may leave (ADR 0192): what the courier
// collects, plus what the store holds, is what the order comes to.

const paise = (value: number) => value as Paise

const payment = (
  captured: readonly number[],
  refunds: readonly (readonly [amount: number, status?: string])[] = []
): HeldPayment => ({
  captures: captured.map((amount) => ({ amount })),
  refunds: refunds.map(([amount, status = "succeeded"]) => ({ amount, status })),
})

describe("heldPaise", () => {
  it("is nothing for a payment that nobody captured, such as a cash order's or one that Razorpay only authorised", () => {
    expect(heldPaise([])).toBe(0)
    expect(heldPaise([payment([]), { captures: null, refunds: null }])).toBe(0)
  })

  it("adds what every payment of the order took, in one part or in several, less what went back", () => {
    expect(heldPaise([payment([1598])])).toBe(159_800)
    // Razorpay's payment, and what an edit added marked as paid in a collection of its own.
    expect(heldPaise([payment([1598]), payment([1499])])).toBe(309_700)
    expect(heldPaise([payment([500, 1098], [[200]]), payment([1499], [[1499]])])).toBe(139_800)
  })

  it("rounds to paise once, at the end, however many fractions a discount left", () => {
    expect(heldPaise([payment([3686.4331], [[1382.53]])])).toBe(230_390)
    expect(heldPaise([payment([0.004]), payment([0.004]), payment([0.004])])).toBe(1)
  })

  it("counts a refund still under way as gone, since it may be, and never one that failed", () => {
    expect(heldPaise([payment([1598], [[200, "pending"]])])).toBe(139_800)
    expect(heldPaise([payment([1598], [[200, "failed"]])])).toBe(159_800)
  })
})

describe("waitingPaise", () => {
  it("is what was asked back and nobody has answered for, over every payment of the order", () => {
    expect(waitingPaise([])).toBe(0)
    expect(waitingPaise([payment([1598], [[200], [300, "failed"]])])).toBe(0)
    const two = [payment([1598], [[200, "pending"], [100]]), payment([1499], [[50, "pending"]])]
    expect(waitingPaise(two)).toBe(25_000)
  })
})

describe("parcelRefusal", () => {
  const guide = "“An order that Create shipment refuses” in deploy/README.md says what to do."
  /** An order of ₹1,598, ₹99 of it for the delivery, whose invoice says what it comes to. */
  const refusal = (changes: Partial<ParcelMoney>): string | null => {
    const order = { payment_method: "cod", order_paise: paise(159_800), ...changes } as const
    return parcelRefusal({
      display_id: 1001,
      delivery_paise: paise(9_900),
      credited_paise: paise(0),
      held_paise: paise(0),
      waiting_paise: paise(0),
      collects_paise: collectedPaise(order.payment_method, order.order_paise),
      ...order,
    })
  }
  const online = (changes: Partial<ParcelMoney>) =>
    refusal({ payment_method: "razorpay", ...changes })

  it("lets a cash order leave that the store holds nothing for, and one paid online that it holds the whole of", () => {
    expect(refusal({})).toBeNull()
    expect(online({ held_paise: paise(159_800) })).toBeNull()
  })

  it("lets one paid online leave once a part went back, since the order comes to that much less", () => {
    expect(online({ order_paise: paise(139_800), held_paise: paise(139_800) })).toBeNull()
  })

  it("takes a paisa between the two for rounding, and two for money", () => {
    for (const order_paise of [paise(159_799), paise(159_801)]) {
      expect(online({ order_paise, held_paise: paise(159_800) })).toBeNull()
    }
    expect(online({ held_paise: paise(159_798) })).toContain("the store holds ₹1,597.98 for it")
    expect(refusal({ held_paise: paise(2) })).toContain("the store holds ₹0.02 for it")
  })

  it("refuses a cash order that the store holds money for, the whole or a part, since the courier collects all of it again", () => {
    expect(refusal({ held_paise: paise(159_800) })).toBe(
      `Order #1001 comes to ₹1,598. The courier would collect ₹1,598, and the store holds ₹1,598 for it already, so it isn't shipped. ${guide}`
    )
    expect(refusal({ held_paise: paise(50_000) })).toContain("the store holds ₹500 for it already")
  })

  it("refuses a parcel whose invoice asks for another amount than the order comes to", () => {
    expect(refusal({ order_paise: paise(149_900), collects_paise: paise(299_800) })).toContain(
      "comes to ₹1,499. The courier would collect ₹2,998, and the store holds ₹0 for it"
    )
  })

  it("refuses one paid online that something is still owed for, or whose payment nobody captured", () => {
    expect(online({ order_paise: paise(309_700), held_paise: paise(159_800) })).toBe(
      `Order #1001 comes to ₹3,097, and the store holds ₹1,598 for it. The courier collects nothing for an order paid online, so ₹1,499 would never be paid, and it isn't shipped. ${guide}`
    )
    expect(online({ held_paise: paise(0) })).toContain("so ₹1,598 would never be paid")
  })

  it("has a parcel wait for a refund that nobody has answered for, and asks nobody for its money", () => {
    const waiting = { held_paise: paise(109_800), waiting_paise: paise(50_000) }
    expect(online(waiting)).toBe(
      "Order #1001 has a refund of ₹500 that Razorpay hasn't answered for yet, so it isn't shipped now. The store finds out by itself, usually within 15 minutes. Create the shipment then."
    )
    // It is the refund of what an edit took off: gone or not, nothing is left to pay.
    expect(online({ ...waiting, order_paise: paise(109_800) })).toBeNull()
  })

  it("refuses one paid online that the shopper is owed money for, until it went back", () => {
    expect(online({ order_paise: paise(149_900), held_paise: paise(299_800) })).toBe(
      "Order #1001 comes to ₹1,499, and the store holds ₹2,998 for it. Refund the shopper ₹1,499 in Admin, then create the shipment."
    )
  })

  it("asks for no second refund when the first was made before the edit it was for, which Medusa takes off the order twice", () => {
    const once = {
      order_paise: paise(0),
      credited_paise: paise(149_900),
      held_paise: paise(149_900),
    }
    expect(online(once)).toBe(
      `Order #1001 comes to ₹0, and the store holds ₹1,499 for it, so it isn't shipped. ${guide}`
    )
  })

  it("refuses an order whose pieces were all refunded, the delivery with them or not", () => {
    const refused = "Order #1001 was refunded, and a refunded order is not shipped"
    const back = (order_paise: Paise) => ({
      ...{ order_paise, held_paise: order_paise, credited_paise: paise(159_800 - order_paise) },
    })
    expect(online(back(paise(0)))).toBe(refused)
    expect(online(back(paise(9_900)))).toBe(refused)
    expect(refusal({ ...back(paise(0)) })).toBe(refused)
    // Free delivery: the pieces are the whole order.
    expect(online({ ...back(paise(0)), delivery_paise: paise(0) })).toBe(refused)
    // ₹874.125 for the piece, of which ₹874.12 went back (ADR 0194).
    expect(online(back(paise(9_901)))).toBe(refused)
    expect(online(back(paise(9_902)))).toBeNull()
    expect(online(back(paise(10_000)))).toBeNull()
  })

  it("lets an order leave whose pieces a promotion made free, which nobody refunded", () => {
    expect(refusal({ order_paise: paise(9_900) })).toBeNull()
  })
})
