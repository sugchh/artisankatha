import { describe, expect, it } from "vitest"

import { toPaise, type Paise } from "./money"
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
  orderAmounts,
  orderTotals,
  paymentSentence,
  refundOwedSentence,
  refundPartsSentence,
  refundSinceLine,
  refundSinceSentence,
  summaryRows,
  wontArrive,
  type RefundSince,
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
  it("walks the seven stages and the five steps in order and keeps the two token lifetimes", () => {
    expect(ORDER_STAGES).toEqual([
      ...["placed", "packed", "shipped", "delivered"],
      ...["returning", "returned", "cancelled"],
    ])
    // The phone confirmation of cash on delivery comes before anything is packed (ADR-140).
    expect(ORDER_STEPS).toEqual(["placed", "confirmed", "packed", "shipped", "delivered"])
    expect(ORDER_VIEW_TOKEN_HOURS).toBe(24)
    expect(ORDER_EMAIL_LINK_DAYS).toBe(7)
  })
})

// The store's own (ADR 0206): the stages of an order that its buyer waits for no more.
describe("wontArrive", () => {
  it("is so of a cancelled order and of one whose parcel comes back or is back, and of no other", () => {
    expect(ORDER_STAGES.filter(wontArrive)).toEqual(["returning", "returned", "cancelled"])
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

// The store's own (ADR 0191): a cancelled order whose refund Razorpay didn't take.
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

// The store's own (ADR 0191), in the owner's words of 23 December 2026: a cancelled order paid online,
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

// The store's own (ADR 0205): a cancelled order of which some had gone back before.
describe("refundSinceSentence and refundSinceLine", () => {
  const words = (
    { earlier = 25_000, ...given }: Partial<Record<keyof RefundSince, number>>,
    method: PaymentProvider = "razorpay"
  ) => {
    const back = { paid: 159_800, earlier, started: earlier, owed: 0, by_upi: 0, ...given }
    const { paid, earlier: before, started, owed, by_upi } = back
    const since: RefundSince = {
      ...{ paid: paise(paid), earlier: paise(before), started: paise(started) },
      ...{ owed: paise(owed), by_upi: paise(by_upi) },
    }
    return [refundSinceSentence(method, since), refundSinceLine(method, since)]
  }

  it("names what went earlier, then the refund that has started with when it arrives", () => {
    expect(words({ started: 159_800 })).toEqual([
      "We sent back ₹250 earlier. We've started a refund of the other ₹1,348, back to the account you paid from. It should reach you within 5 to 7 working days.",
      "We sent back ₹250 earlier, and the other ₹1,348 goes back to the account you paid from.",
    ])
  })

  it("says that the rest hasn't started while it hasn't, and that an email follows once it has", () => {
    expect(words({ owed: 134_800 })).toEqual([
      "We sent back ₹250 earlier. The refund of the other ₹1,348 hasn't started yet. It goes to the account you paid from. We'll email you as soon as it has started.",
      "We sent back ₹250 earlier, and the other ₹1,348 goes back to the account you paid from.",
    ])
  })

  it("names the part that has started, the part that hasn't and the part by UPI, and calls the last of them the other", () => {
    expect(words({ started: 75_000, owed: 84_800 })).toEqual([
      "We sent back ₹250 earlier. We've started a refund of ₹500, back to the account you paid from. It should reach you within 5 to 7 working days. The refund of the other ₹848 hasn't started yet. It goes to the account you paid from. We'll email you as soon as it has started.",
      "We sent back ₹250 earlier, and the other ₹1,348 goes back to the account you paid from.",
    ])
    expect(words({ paid: 309_700, started: 159_800, by_upi: 149_900 })).toEqual([
      "We sent back ₹250 earlier. We've started a refund of ₹1,348, back to the account you paid from. It should reach you within 5 to 7 working days. We'll send the other ₹1,499 to you by UPI.",
      "We sent back ₹250 earlier, ₹1,348 goes back to the account you paid from, and the other ₹1,499 goes back to you by UPI.",
    ])
  })

  it("says that everything went back earlier when it did, and promises nothing more", () => {
    const all = "We sent back everything you paid, ₹1,598, earlier."
    expect(words({ earlier: 159_800 })).toEqual([all, all])
    // Less than was paid, as when the rest isn't the store's to send.
    expect(words({})).toEqual(["We sent back ₹250 earlier.", "We sent back ₹250 earlier."])
  })

  it("calls no part the other while what is named comes to less than was paid", () => {
    // Of ₹3,097, the ₹1,499 that was marked as paid had gone by UPI before, all of it or ₹500 of it.
    expect(words({ paid: 309_700, started: 159_800 })).toEqual([
      "We sent back ₹250 earlier. We've started a refund of ₹1,348, back to the account you paid from. It should reach you within 5 to 7 working days.",
      "We sent back ₹250 earlier, and ₹1,348 goes back to the account you paid from.",
    ])
    expect(words({ paid: 309_700, started: 159_800, by_upi: 99_900 })).toEqual([
      "We sent back ₹250 earlier. We've started a refund of ₹1,348, back to the account you paid from. It should reach you within 5 to 7 working days. We'll send ₹999 to you by UPI.",
      "We sent back ₹250 earlier, ₹1,348 goes back to the account you paid from, and ₹999 goes back to you by UPI.",
    ])
  })

  it("speaks of UPI to a shopper who paid in cash, and promises an email only for what isn't sent yet", () => {
    const other = "We sent back ₹250 earlier, and the other ₹1,348 goes back to you by UPI."
    expect(words({ owed: 134_800 }, "cod")).toEqual([
      "We sent back ₹250 earlier. The refund of the other ₹1,348 hasn't started yet. It goes to you by UPI. We'll email you as soon as it has started.",
      other,
    ])
    expect(words({ started: 159_800 }, "cod")).toEqual([
      "We sent back ₹250 earlier. We've sent the other ₹1,348 back to you by UPI.",
      other,
    ])
    expect(words({ by_upi: 134_800 }, "cod")).toEqual([
      "We sent back ₹250 earlier. We'll send the other ₹1,348 to you by UPI.",
      other,
    ])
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

// The store's own (ADR 0194): an order's lines and sums from what its lines cost, in Medusa's rupees,
// and what the shopper was charged. The rows add up to the total, and the lines with the delivery too.
describe("orderAmounts", () => {
  const line = (price: number, discount = 0) => ({ price, discount })
  /** Whether the lines and the rows each add up to what was charged. */
  const addsUp = ({ lines, totals }: ReturnType<typeof orderAmounts>) => {
    const { subtotal_paise, discount_paise, delivery_paise, total_paise } = totals
    const later = (totals.taken_out_paise ?? 0) - (totals.unpaid_paise ?? 0)
    const sum = lines.reduce<number>((all, one) => all + one, 0)
    return [
      sum + delivery_paise + later,
      subtotal_paise - discount_paise + delivery_paise + later,
    ].every((all) => all === total_paise)
  }

  it("rounds the order once, and puts what the lines' own rounding leaves on the largest", () => {
    // 12.5% off ₹999 and ₹649 is ₹874.125 and ₹567.875, and ₹99 for the delivery: ₹1,541.
    const amounts = orderAmounts({
      lines: [line(999, 124.875), line(649, 81.125)],
      delivery: 99,
      charged: paise(154_100),
    })

    expect(amounts).toEqual({
      lines: [87_412, 56_788],
      totals: {
        ...{ subtotal_paise: 164_800, discount_paise: 20_600 },
        ...{ delivery_paise: 9_900, total_paise: 154_100 },
      },
    })
    expect(addsUp(amounts)).toBe(true)
  })

  it("shows no discount for a paisa of rounding alone", () => {
    // Two amounts with half a paisa and no promotion, such as a delivery at 12.5% off.
    const amounts = orderAmounts({
      lines: [line(999.005)],
      delivery: 86.625,
      charged: paise(108_563),
    })

    expect(amounts.totals.discount_paise).toBe(0)
    expect(addsUp(amounts)).toBe(true)
  })

  it("takes a paisa between the order and its payment for a rounding, and two for an edit", () => {
    const charged = (total: number) =>
      orderAmounts({ lines: [line(999)], delivery: 99, charged: paise(total) })

    for (const total of [109_799, 109_801]) {
      const { lines, totals } = charged(total)
      expect(lines).toEqual([total - 9_900])
      expect(totals).toEqual({
        ...{ subtotal_paise: total - 9_900, discount_paise: 0 },
        ...{ delivery_paise: 9_900, total_paise: total },
      })
    }
    expect(charged(109_802).totals.taken_out_paise).toBe(2)
    expect(charged(109_798).totals.unpaid_paise).toBe(2)
  })

  it("names what was paid for pieces that an edit took out, so the rows still come to what was charged", () => {
    // Three at 12.5% off, ₹2,622.38, of which one stays at ₹874.13.
    const amounts = orderAmounts({
      lines: [line(999, 124.875)],
      delivery: 0,
      charged: paise(262_238),
    })

    expect(amounts.totals).toMatchObject({ total_paise: 262_238, taken_out_paise: 174_825 })
    expect(addsUp(amounts)).toBe(true)
    expect(summaryRows(amounts.totals)).toEqual([
      { label: "Subtotal", amount: "₹999" },
      { label: "Discount", amount: "\u2212₹124.87" },
      { label: "Delivery", amount: "Free" },
      { label: "Pieces taken out", amount: "₹1,748.25" },
    ])
  })

  it("names what isn't paid yet of a piece that an edit added, which is no discount", () => {
    const amounts = orderAmounts({ lines: [line(2998)], delivery: 0, charged: paise(149_900) })

    expect(amounts.totals).toMatchObject({ discount_paise: 0, unpaid_paise: 149_900 })
    expect(addsUp(amounts)).toBe(true)
    expect(summaryRows(amounts.totals).at(-1)).toEqual({
      ...{ label: "Not paid yet", amount: "\u2212₹1,499" },
    })
  })

  it("adds up for every small bag of prices with paise and percentages with fractions", () => {
    const apart: string[] = []
    for (const [first, second] of [
      ...[
        [1234.567, 0.99],
        [333.33, 100.05],
        [77.77, 0.01],
        [999, 1199],
      ],
    ] as [number, number][]) {
      for (const percent of [0, 2.5, 12.5, 33.33]) {
        for (const delivery of [0, 99, 66.33, 86.625]) {
          const lines = [first * 3, second].map((price) => line(price, (price * percent) / 100))
          const sum = lines.reduce((all, { price, discount }) => all + price - discount, delivery)
          const amounts = orderAmounts({ lines, delivery, charged: toPaise(sum) })
          if (!addsUp(amounts)) apart.push(`${first} and ${second} at ${percent}%, ${delivery}`)
        }
      }
    }
    expect(apart).toEqual([])
  })
})
