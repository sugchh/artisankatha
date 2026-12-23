import { describe, expect, it } from "vitest"

import type { Paise } from "./money"
import type { PaymentProvider } from "./payment"
import {
  ORDER_EMAIL_LINK_DAYS,
  ORDER_STAGES,
  ORDER_STEPS,
  ORDER_VIEW_TOKEN_HOURS,
  deliveryAmount,
  displayIdOf,
  lineWords,
  orderNumber,
  orderTotals,
  paymentSentence,
  refundOwedSentence,
  refundPartsSentence,
  summaryRows,
} from "./order"

const paise = (value: number) => value as Paise

// The order's shared words (04 E.4.8, E.5; 05 §7.7, §7.28): the stages an
// order passes, the steps the timeline walks, the two token lifetimes, and
// the payment sentence the confirmation email writes.
//
// The old store's order.test.ts whole. The token lifetimes are the order link's (ADR 0145). The
// delivery's amount takes paise, as every amount of the store does, so its case hands it paise
// (ADR 0101).

describe("the order's shared constants", () => {
  it("walks the five stages and the five steps in order and keeps the two token lifetimes", () => {
    expect(ORDER_STAGES).toEqual(["placed", "packed", "shipped", "delivered", "cancelled"])
    // The phone confirmation of cash on delivery comes before anything is packed (ADR-140).
    expect(ORDER_STEPS).toEqual(["placed", "confirmed", "packed", "shipped", "delivered"])
    expect(ORDER_VIEW_TOKEN_HOURS).toBe(24)
    expect(ORDER_EMAIL_LINK_DAYS).toBe(7)
  })
})

// The order number a buyer reads (ADR 0163): Medusa's number stays 1042, and the store writes AK-1042.
describe("orderNumber", () => {
  it("writes the number Medusa gave the order as AK-1042", () => {
    expect(orderNumber(1001)).toBe("AK-1001")
    expect(orderNumber(1042)).toBe("AK-1042")
  })
})

describe("displayIdOf", () => {
  it("reads the number back from either form the operator copies", () => {
    expect(displayIdOf("AK-1042")).toBe(1042)
    expect(displayIdOf("1042")).toBe(1042)
  })

  it.each([
    ["nothing", ""],
    ["nought", "0"],
    ["a leading nought", "AK-01042"],
    ["Admin's own form", "#1042"],
    ["the prefix alone", "AK-"],
    ["Shiprocket's second reference", "AK-1042-2"],
    ["an invoice's number", "AK/26-27/000123"],
    ["a decimal", "10.5"],
    ["a space round it", " 1042"],
  ])("answers null for %s", (_, text) => {
    expect(displayIdOf(text)).toBeNull()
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

// The store's own (ADR 0170): a cancelled order whose refund Razorpay didn't take.
describe("refundOwedSentence", () => {
  it("says that everything paid goes back, where to, and that an email follows once it has started", () => {
    expect(refundOwedSentence("razorpay", { started: paise(0), owed: paise(159_800) })).toBe(
      "You paid ₹1,598, and all of it goes back to the account you paid from. The refund hasn't started yet: we'll email you as soon as it has."
    )
    expect(refundOwedSentence("cod", { started: paise(0), owed: paise(159_800) })).toBe(
      "You paid ₹1,598, and all of it goes back to you by UPI. The refund hasn't started yet: we'll email you as soon as it has."
    )
  })

  it("tells the part that has started from the part that hasn't", () => {
    expect(refundOwedSentence("razorpay", { started: paise(50_000), owed: paise(109_800) })).toBe(
      "We've started a refund of ₹500. The other ₹1,098 you paid goes back to the account you paid from too: that refund hasn't started yet, and we'll email you as soon as it has."
    )
  })
})

// The store's own (ADR 0170), in the owner's words of 23 December 2026: a cancelled order paid online,
// of which the shopper had sent a part by UPI. And a cash order that was marked as paid, whose sentence
// is the first of the owed refund's own.
describe("refundPartsSentence", () => {
  const sentence = (
    started: number,
    owed: number,
    by_upi: number,
    method: PaymentProvider = "razorpay"
  ) =>
    refundPartsSentence(method, {
      ...{ started: paise(started), owed: paise(owed), by_upi: paise(by_upi) },
    })

  it("tells the refund to the account they paid from the part that comes by UPI", () => {
    expect(sentence(159_800, 0, 149_900)).toBe(
      "We've started a refund of ₹1,598 back to the account you paid from. We'll send the other ₹1,499 to you by UPI."
    )
  })

  it("says so of the part by UPI while the refund hasn't started, in whole or in part", () => {
    expect(sentence(0, 159_800, 149_900)).toBe(
      "You paid ₹1,598, and all of it goes back to the account you paid from. The refund hasn't started yet: we'll email you as soon as it has. We'll send the other ₹1,499 to you by UPI."
    )
    expect(sentence(50_000, 109_800, 149_900)).toBe(
      "We've started a refund of ₹500. The other ₹1,098 you paid goes back to the account you paid from too: that refund hasn't started yet, and we'll email you as soon as it has. We'll send the other ₹1,499 to you by UPI."
    )
  })

  it("says that a cash order's money goes back, never that it went nor that an email follows, unless one does", () => {
    expect(sentence(0, 0, 115_000, "cod")).toBe(
      "You paid ₹1,150, and all of it goes back to you by UPI."
    )
    expect(sentence(0, 100_000, 15_000, "cod")).toBe(
      "You paid ₹1,150, and all of it goes back to you by UPI. The refund hasn't started yet: we'll email you as soon as it has."
    )
  })

  it("promises no email for the rest of a cash order of which a part went back before", () => {
    expect(sentence(50_000, 0, 65_000, "cod")).toBe("We'll send the other ₹650 to you by UPI.")
  })

  it("speaks of UPI alone when Razorpay never took the online part, and of no refund of nothing", () => {
    expect(sentence(0, 0, 149_900)).toBe("We'll send ₹1,499 to you by UPI.")
  })

  it("never says that a part which went by UPI before the cancellation goes to the account, nor that it is still to come", () => {
    expect(sentence(159_800, 0, 0)).toBe(
      "We've started a refund of ₹1,598 back to the account you paid from."
    )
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
