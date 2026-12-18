import { describe, expect, it } from "vitest"

import type { Paise } from "./money"
import {
  ORDER_STAGES,
  ORDER_STEPS,
  deliveryAmount,
  lineWords,
  orderTotals,
  paymentSentence,
  summaryRows,
} from "./order"

const paise = (value: number) => value as Paise

// The order's shared words (04 E.4.8, E.5; 05 §7.7, §7.28): the stages an
// order passes, the steps the timeline walks, the two token lifetimes, and
// the payment sentence the confirmation email writes.
//
// The old store's order.test.ts whole. The token lifetimes come with the order link (slice 68), so
// their case waits (ADR 0011). The delivery's amount takes paise, as every amount of the store
// does, so its case hands it paise (ADR 0101).

describe("the order's shared constants", () => {
  it.skip("slice 68: walks the five stages and the five steps in order and keeps the two token lifetimes", () => {
    expect(ORDER_STAGES).toEqual(["placed", "packed", "shipped", "delivered", "cancelled"])
    // The phone confirmation of cash on delivery comes before anything is packed (ADR-140).
    expect(ORDER_STEPS).toEqual(["placed", "confirmed", "packed", "shipped", "delivered"])
    // @ts-expect-error slice 68 brings ORDER_VIEW_TOKEN_HOURS
    expect(ORDER_VIEW_TOKEN_HOURS).toBe(24)
    // @ts-expect-error slice 68 brings ORDER_EMAIL_LINK_DAYS
    expect(ORDER_EMAIL_LINK_DAYS).toBe(7)
  })
})

describe("orderTotals and summaryRows", () => {
  it("puts a sub-paise promotion's rounding on the discount row, so the rows add up to the charged total (ADR-13)", () => {
    // ₹1,499 less 12.5% is ₹1,311.625; with ₹99 delivery the total rounds to ₹1,410.63.
    const totals = orderTotals(paise(149_900), paise(9_900), paise(141_063))
    expect(totals).toEqual({
      subtotal_paise: 149_900,
      discount_paise: 18_737,
      delivery_paise: 9_900,
      total_paise: 141_063,
    })
    expect(summaryRows(totals)).toEqual([
      { label: "Subtotal", amount: "₹1,499" },
      { label: "Discount", amount: "\u2212₹187.37" },
      { label: "Delivery", amount: "₹99" },
    ])
  })

  it("shows no discount row without one, Free delivery at nought, and never a negative discount", () => {
    expect(summaryRows(orderTotals(paise(320_000), paise(0), paise(320_000)))).toEqual([
      { label: "Subtotal", amount: "₹3,200" },
      { label: "Delivery", amount: "Free" },
    ])
    expect(orderTotals(paise(100), paise(0), paise(150)).discount_paise).toBe(0)
  })

  it("says the delivery's amount as the Delivery row does, for checkout's Delivery panel too", () => {
    expect(deliveryAmount(paise(0))).toBe("Free")
    expect(deliveryAmount(paise(9_900))).toBe("₹99")
  })
})

describe("paymentSentence", () => {
  it("tells a cash-on-delivery buyer what to pay the courier and that the store will call", () => {
    expect(paymentSentence("cod", paise(134_900))).toBe(
      "Cash on delivery. Pay ₹1,349 to the courier when your order arrives. We'll call you to confirm your order before it leaves."
    )
  })

  it("states an online payment as paid, the amount left to the sums above it", () => {
    expect(paymentSentence("razorpay", paise(141_063))).toBe("Paid online.")
  })
})

// The store's own (ADR 0139): a line's words, as the confirmation page writes them.
describe("lineWords", () => {
  it("writes the option, the count, made to order and what is included, one sentence after another", () => {
    expect(
      lineWords({
        option: "Size: Large",
        quantity: 2,
        made_to_order: false,
        included: ["Two baskets with lids. Cloth not included."],
      })
    ).toBe("Size: Large. 2 pieces. Two baskets with lids. Cloth not included.")
    expect(
      lineWords({ option: null, quantity: 1, made_to_order: true, included: ["One saree."] })
    ).toBe("1 piece, made to order. One saree.")
    expect(lineWords({ option: null, quantity: 1, made_to_order: false, included: [] })).toBe(
      "1 piece."
    )
  })
})
