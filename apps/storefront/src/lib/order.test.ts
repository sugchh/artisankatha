import { BUSINESS, type OrderViewDTO } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import {
  codOrderView,
  deliveredOrderView,
  orderView,
  packedOrderView,
  returningOrderView,
  shippedOrderView,
} from "./order.fixtures"
import {
  codCallout,
  everySteps,
  helpWords,
  invoiceWords,
  isOrderLinkToken,
  lineWords,
  nextStep,
  orderCookie,
  orderLead,
  orderLineWords,
  orderPlacedLine,
  orderRowWords,
  orderSums,
  orderWhatsAppHref,
  stageView,
  timelineSteps,
  totalWords,
  whatHappensNext,
} from "./order"

// The confirmation's and the order link's words for an order (05 §7.28,
// §8.11, §8.12; ADR-140, ADR-152, ADR-174, ADR-176): the timeline's steps,
// each with its date or the date it is expected, the tracking link and the
// AWB on the way, the cash-on-delivery call's step and its panel before and
// after the operator records it, the line under the order number on the
// confirmation, the order stage's word and icon, the Invoice card's words,
// how to ask for a cancellation or a return as the order stands, a line's
// words on the confirmation and on an order's page, and the total's name.
// The order pages' head, the placed line and the next step, and their
// record are read on the pages themselves (order-view-page.test.tsx). The
// sums, with the total at what the buyer was charged and each refund on its
// own line under it (ADR-331). A date and its month are joined by a
// non-breaking space (05 §3.6).
//
// The old store's order.test.ts whole. The order's page came with the account's (ADR 0136), and
// with it the help section, a line's words there, the placed line, WhatsApp, the stage's word and
// the invoice's line; the parcel's way came with Create shipment (ADR 0141). The reviews wait for
// slice 73, as their case says (ADR 0011). Before an invoice exists the line says when it comes, where the
// old said "Not issued yet.", and a cancelled order with none says why (the owner's words, ADR
// 0140).

const NBSP = " "
const prepaid = orderView()

const words = (order: OrderViewDTO) =>
  timelineSteps(order).map(({ name, detail, state }) => [name, detail, state])

/** The order with its delivered step expected between two other days. */
const deliveredBetween = (from: string, to: string) =>
  orderView({
    steps: prepaid.steps.map((step) =>
      step.step === "delivered" ? { ...step, expected: { from, to } } : step
    ),
  })

/** The order as it reads when the courier gave no promise. */
const withoutPromise = (order: OrderViewDTO): OrderViewDTO => ({
  ...order,
  promise: null,
  steps: order.steps.map((step) => ({ ...step, expected: null })),
})

describe("timelineSteps", () => {
  it("names an online order's four steps with the day it was placed and the days the rest are expected", () => {
    expect(words(prepaid)).toEqual([
      ["Placed", `Saturday 3${NBSP}October`, "done"],
      ["Packed", `By Monday 5${NBSP}October`, "current"],
      ["On its way", `Leaves by Monday 5${NBSP}October`, "upcoming"],
      ["At your door", `Expected 7 to 11${NBSP}October`, "upcoming"],
    ])
  })

  it("puts the call before packing for cash on delivery, and asks for the cash at the door", () => {
    expect(words(codOrderView(null))).toEqual([
      ["Placed", `Saturday 3${NBSP}October`, "done"],
      ["Confirmed with you", "By phone or WhatsApp, before we pack", "current"],
      ["Packed", `By Monday 5${NBSP}October`, "upcoming"],
      ["On its way", `Leaves by Monday 5${NBSP}October`, "upcoming"],
      [
        "At your door",
        `Expected 7 to 11${NBSP}October. Pay ₹4,912.63 in cash at the door.`,
        "upcoming",
      ],
    ])
  })

  it("says the cash was paid at the door once a cash-on-delivery order is delivered", () => {
    const delivered = deliveredOrderView({ payment_method: "cod" })
    expect(words(delivered).at(-1)).toEqual([
      "At your door",
      `Sunday 11${NBSP}October. Paid ₹4,912.63 in cash.`,
      "done",
    ])
    expect(words(shippedOrderView({ payment_method: "cod" })).at(-1)).toEqual([
      "At your door",
      `Expected 7 to 11${NBSP}October. Pay ₹4,912.63 in cash at the door.`,
      "current",
    ])
  })

  it("dates the call once the operator has recorded it, with packing current", () => {
    expect(words(codOrderView("2026-10-04T06:30:00.000Z")).slice(1, 3)).toEqual([
      ["Confirmed with you", `Sunday 4${NBSP}October`, "done"],
      ["Packed", `By Monday 5${NBSP}October`, "current"],
    ])
  })

  it("names the making in the packed step when a piece is made to order", () => {
    const items = [{ ...prepaid.items[0]!, made_to_order: true }]
    expect(timelineSteps(orderView({ items }))[1]).toMatchObject({ name: "Made and packed" })
  })

  it("writes a window across two months, a window of one day, and no date when the courier gave no promise", () => {
    expect(timelineSteps(deliveredBetween("2026-10-30", "2026-11-02"))[3]!.detail).toBe(
      `Expected 30${NBSP}October to 2${NBSP}November`
    )
    expect(timelineSteps(deliveredBetween("2026-10-10", "2026-10-10"))[3]!.detail).toBe(
      `Expected 10${NBSP}October`
    )
    expect(timelineSteps(withoutPromise(prepaid)).map((step) => step.detail)).toEqual([
      `Saturday 3${NBSP}October`,
      null,
      null,
      null,
    ])
    expect(timelineSteps(withoutPromise(codOrderView(null))).at(-1)!.detail).toBe(
      "Pay ₹4,912.63 in cash at the door."
    )
  })
})

describe("timelineSteps on the way", () => {
  it("dates packed and on its way from the fulfilment, and carries the tracking page, the AWB and the courier's last scan on the way", () => {
    const steps = timelineSteps(shippedOrderView())
    expect(steps.map(({ name, detail, state }) => [name, detail, state])).toEqual([
      ["Placed", `Saturday 3${NBSP}October`, "done"],
      ["Packed", `Monday 5${NBSP}October`, "done"],
      ["On its way", `Monday 5${NBSP}October`, "done"],
      ["At your door", `Expected 7 to 11${NBSP}October`, "current"],
    ])
    expect(steps.map((step) => step.tracking)).toEqual([
      null,
      null,
      {
        url: "https://shiprocket.co/tracking/123456789012",
        awb: "AWB 123456789012",
        courierStatus: `In transit, Tuesday 6${NBSP}October`,
      },
      null,
    ])
  })

  it("carries the tracking page from the moment the parcel is booked, before any scan, and none before that", () => {
    expect(timelineSteps(packedOrderView())[2]!.tracking).toEqual({
      url: "https://shiprocket.co/tracking/123456789012",
      awb: "AWB 123456789012",
      courierStatus: null,
    })
    expect(timelineSteps(prepaid).every((step) => step.tracking === null)).toBe(true)
  })

  it("reads a parcel delivered without a courier scan as on its way all the same, undated", () => {
    const steps = timelineSteps(
      deliveredOrderView({
        steps: deliveredOrderView().steps.map((step) =>
          step.step === "shipped" ? { ...step, done_on: null } : step
        ),
      })
    )
    expect(steps[2]).toMatchObject({ name: "On its way", detail: null, state: "done" })
    expect(steps[3]).toMatchObject({ name: "At your door", detail: `Sunday 11${NBSP}October` })
  })
})

describe("everySteps", () => {
  it("folds the timeline's steps under the next step, and has none once the order is cancelled", () => {
    expect(everySteps(prepaid)?.map(({ name }) => name)).toEqual([
      "Placed",
      "Packed",
      "On its way",
      "At your door",
    ])
    expect(everySteps(orderView({ stage: "cancelled" }))).toBeNull()
    expect(everySteps({ ...codOrderView(null), stage: "cancelled" })).toBeNull()
  })
})

describe("canWriteReview", () => {
  it.skip("slice 73: lets the buyer write a review of a piece with none yet, or with one declined, and not while one waits or is up", () => {
    const sent = { rating: 4, words: "Holds more than it looks." } as const
    // @ts-expect-error slice 73 brings canWriteReview
    expect(canWriteReview({ state: "can_write" })).toBe(true)
    // A declined review frees the piece (ADR-296).
    // @ts-expect-error slice 73 brings canWriteReview
    expect(canWriteReview({ state: "declined", reason: null })).toBe(true)
    // @ts-expect-error slice 73 brings canWriteReview
    expect(canWriteReview({ state: "waiting", ...sent })).toBe(false)
    // @ts-expect-error slice 73 brings canWriteReview
    expect(canWriteReview({ state: "published", handle: "lidded-basket", ...sent })).toBe(false)
    // A line not delivered, or read through the order link, has no review state.
    // @ts-expect-error slice 73 brings canWriteReview
    expect(canWriteReview(null)).toBe(false)
    // @ts-expect-error slice 73 brings canWriteReview
    expect(canWriteReview(undefined)).toBe(false)
  })
})

describe("stageView", () => {
  it("names where the order stands with its icon", () => {
    expect(stageView(prepaid)).toEqual({ words: "Placed", icon: "clock" })
    expect(stageView(packedOrderView())).toEqual({ words: "Packed", icon: "check" })
    expect(stageView(shippedOrderView())).toEqual({ words: "On its way", icon: "truck" })
    expect(stageView(deliveredOrderView())).toEqual({ words: "Delivered", icon: "circle-check" })
    expect(stageView(orderView({ stage: "cancelled" }))).toEqual({
      words: "Cancelled",
      icon: "ban",
    })
  })
})

describe("invoiceWords", () => {
  it("gives the invoice's number and the day it was issued, says when it is cancelled, and that it is not issued yet before", () => {
    expect(invoiceWords(packedOrderView())).toEqual({
      line: `AK/26-27/000123, issued on 5${NBSP}October.`,
      issued: true,
    })
    expect(
      invoiceWords(
        packedOrderView({ invoice: { ...packedOrderView().invoice!, status: "cancelled" } })
      )
    ).toEqual({
      line: `AK/26-27/000123, issued on 5${NBSP}October, cancelled.`,
      issued: true,
    })
    expect(invoiceWords(prepaid)).toEqual({
      line: "We'll issue it when we pack your order.",
      issued: false,
    })
  })

  it("says why a cancelled order has no invoice", () => {
    expect(invoiceWords(orderView({ stage: "cancelled" }))).toEqual({
      line: "No invoice: the order was cancelled before it was packed.",
      issued: false,
    })
  })
})

describe("helpWords", () => {
  const today = "2026-10-06"

  it("says the order can be cancelled until it is packed, and how pieces come back after delivery", () => {
    expect(helpWords(prepaid, today)).toEqual({
      rules: [
        "You can cancel until your order is packed.",
        "After delivery, you can return a piece within 7 days and we'll pick it up free.",
      ],
      write: `Message us with order number AK-1042. We're here ${BUSINESS.support.hours}.`,
    })
  })

  it("says a packed order can no longer be cancelled, and names the pieces that cannot come back", () => {
    const items = [
      prepaid.items[0]!,
      { ...prepaid.items[1]!, title: "Kantha bedspread", made_to_order: true, returnable: false },
    ]
    expect(helpWords(packedOrderView({ items }), today).rules).toEqual([
      "It's packed, so you can't cancel it now.",
      "After delivery, you can return a piece within 7 days and we'll pick it up free. Kantha bedspread was made to order for you, so it can't come back for a change of mind.",
    ])
    const listed = [
      prepaid.items[0]!,
      { ...prepaid.items[1]!, title: "Brass lamp", returnable: false },
      { ...prepaid.items[1]!, title: "Dokra horse", returnable: false },
    ]
    expect(helpWords(packedOrderView({ items: listed }), today).rules[1]).toBe(
      "After delivery, you can return a piece within 7 days and we'll pick it up free. Brass lamp and Dokra horse can't come back for a change of mind, as their pages said."
    )
    expect(helpWords(packedOrderView({ items: [listed[0]!, listed[1]!] }), today).rules[1]).toBe(
      "After delivery, you can return a piece within 7 days and we'll pick it up free. Brass lamp can't come back for a change of mind, as its page said."
    )
    expect(helpWords(shippedOrderView(), today).rules[0]).toBe(
      "It's packed and on its way, so you can't cancel it now."
    )
  })

  it("opens the return window on delivery and closes it 7 days after, keeping the door open for a piece that arrived wrong, while the next step asks for reviews", () => {
    expect(helpWords(deliveredOrderView(), "2026-10-12", 2).rules).toEqual([
      `You can ask to return a piece until Sunday 18${NBSP}October and we'll pick it up free.`,
    ])
    expect(helpWords(deliveredOrderView(), "2026-10-19", 1).rules).toEqual([
      `The 7 days for a change-of-mind return have passed. If a piece arrived damaged or isn't what you ordered, write to us all the same.`,
    ])
  })

  it("leaves a delivered order's return rule to the next step while it asks for no review, so the page says it once", () => {
    expect(helpWords(deliveredOrderView(), "2026-10-12")).toEqual({
      rules: [],
      write: `Message us with order number AK-1042. We're here ${BUSINESS.support.hours}.`,
    })
  })

  it("leaves a cancelled order's rules to the line under its number, which says it is cancelled", () => {
    expect(helpWords(orderView({ stage: "cancelled" }), today)).toEqual({
      rules: [],
      write: `Message us with order number AK-1042 if anything is unclear. We're here ${BUSINESS.support.hours}.`,
    })
  })
})

describe("orderLead", () => {
  it("says what was ordered, how it was paid and when it arrives", () => {
    expect(orderLead(prepaid)).toBe(
      `3 pieces, ₹4,912.63, paid online, reaching you 7 to 11${NBSP}October.`
    )
    expect(orderLead(codOrderView(null))).toBe(
      `3 pieces, ₹4,912.63, cash on delivery, reaching you 7 to 11${NBSP}October.`
    )
  })

  it("leaves the arrival out without a promise, and says a cancelled order is cancelled", () => {
    expect(orderLead(withoutPromise(orderView({ items: [prepaid.items[0]!] })))).toBe(
      "1 piece, ₹4,912.63, paid online."
    )
    expect(orderLead(orderView({ stage: "cancelled" }))).toBe("This order is cancelled.")
  })
})

describe("codCallout", () => {
  it("has nothing to say about an order paid online", () => {
    expect(codCallout(prepaid)).toBeNull()
  })

  it("asks for one quick call first, on the number the shopper gave, before the operator records it", () => {
    expect(codCallout(codOrderView(null))).toEqual({
      confirmed: false,
      title: "One quick call first",
      body: "We'll call or WhatsApp +91 98765 43210 to confirm this order. Your parcel leaves once you've said yes.",
    })
  })

  it("thanks the shopper with the day of the call once it is recorded, and names the cash to keep ready", () => {
    expect(codCallout(codOrderView("2026-10-04T06:30:00.000Z"))).toEqual({
      confirmed: true,
      title: `Thanks for confirming on 4${NBSP}October.`,
      body: "Keep ₹4,912.63 ready for the courier.",
    })
  })

  it("says nothing once the order is cancelled", () => {
    expect(codCallout({ ...codOrderView(null), stage: "cancelled" })).toBeNull()
  })
})

describe("lineWords", () => {
  it("says a line's option, how many pieces, whether it is made to order and what is included", () => {
    const [stole, basket] = prepaid.items
    expect(lineWords(stole!)).toBe("1 piece. One stole. Blouse piece not included.")
    expect(lineWords(basket!)).toBe("Size: Large. 2 pieces.")
    expect(lineWords({ ...stole!, made_to_order: true, included: ["One bedspread."] })).toBe(
      "1 piece, made to order. One bedspread."
    )
  })
})

describe("orderLineWords", () => {
  it("says a line's option, count and making as the confirmation does, without the listing's not-included notes", () => {
    const [stole, basket] = prepaid.items
    expect(orderLineWords(stole!)).toBe("1 piece. One stole.")
    expect(orderLineWords(basket!)).toBe("Size: Large. 2 pieces.")
    expect(
      orderLineWords({
        ...stole!,
        option: "Blouse piece: Not included",
        made_to_order: true,
        included: [
          "One spectacle case. Spectacles, vases and dried flowers not included.",
          "Stand not included.",
          "One fan, design chosen by us; the photographs show the range.",
        ],
      })
    ).toBe(
      "Blouse piece: Not included. 1 piece, made to order. One spectacle case. One fan, design chosen by us; the photographs show the range."
    )
  })
})

describe("totalWords", () => {
  it("names an online order's total as paid, placed or delivered", () => {
    expect(totalWords(prepaid)).toEqual({ label: "Total paid", owed: null })
    expect(totalWords(deliveredOrderView())).toEqual({ label: "Total paid", owed: null })
  })

  it("names a cash-on-delivery order's total as what the courier collects until it is delivered", () => {
    expect(totalWords(codOrderView(null))).toEqual({ label: "Pay on delivery", owed: null })
    expect(totalWords(shippedOrderView({ payment_method: "cod" }))).toEqual({
      label: "Pay on delivery",
      owed: null,
    })
  })

  it("names a delivered cash-on-delivery order's total as paid in cash", () => {
    expect(totalWords(deliveredOrderView({ payment_method: "cod" }))).toEqual({
      label: "Paid in cash",
      owed: null,
    })
  })

  it("names a cancelled cash-on-delivery order's total as cancelled, with nothing to pay", () => {
    expect(totalWords({ ...codOrderView(null), stage: "cancelled" })).toEqual({
      label: "Total, cancelled",
      owed: "Nothing to pay.",
    })
  })

  it("names a cancelled online order's total as cancelled, with the refund of all of it", () => {
    expect(totalWords(orderView({ stage: "cancelled" }))).toEqual({
      label: "Total, cancelled",
      owed: "We've started a refund of everything you paid, ₹4,912.63, back to the account you paid from. It should reach you within 5 to 7 working days of the cancellation.",
    })
  })

  // The store's own (ADR 0191): Razorpay didn't take the refund, and the store sends it by itself.
  it("never says that a cancelled order's refund has started while Razorpay hasn't taken it, in whole or in part", () => {
    const owed = 491_263 as never
    expect(totalWords(orderView({ stage: "cancelled", refund_owed_paise: owed }))).toEqual({
      label: "Total, cancelled",
      owed: "You paid ₹4,912.63, and all of it goes back to the account you paid from. The refund hasn't started yet: we'll email you as soon as it has.",
    })
    const part = orderView({
      stage: "cancelled",
      refunds: [{ amount_paise: 91_263 as never, started_on: "2026-10-31" }],
      refund_owed_paise: 400_000 as never,
    })
    expect(totalWords(part).owed).toBe(
      "We've started a refund of ₹912.63. The other ₹4,000 you paid goes back to the account you paid from too: that refund hasn't started yet, and we'll email you as soon as it has."
    )
    const cash = { ...codOrderView(null), stage: "cancelled" as const, refund_owed_paise: owed }
    expect(totalWords(cash).owed).toBe(
      "You paid ₹4,912.63, and all of it goes back to you by UPI. The refund hasn't started yet: we'll email you as soon as it has."
    )
  })

  // The store's own (ADR 0191), in the owner's words: a part of what was paid had come by UPI.
  it("tells the refund to the account from the part that comes back by UPI, and counts none of that as started", () => {
    const online = { amount_paise: 159_800 as never, started_on: "2026-10-31" }
    const parted = (over: Partial<OrderViewDTO>) =>
      totalWords(orderView({ stage: "cancelled", refund_by_upi_paise: 149_900 as never, ...over }))
    expect(parted({ refunds: [online] })).toEqual({
      label: "Total, cancelled",
      owed: "We've started a refund of ₹1,598 back to the account you paid from. We'll send the other ₹1,499 to you by UPI.",
    })
    expect(parted({ refund_owed_paise: 159_800 as never }).owed).toBe(
      "You paid ₹1,598, and all of it goes back to the account you paid from. The refund hasn't started yet: we'll email you as soon as it has. We'll send the other ₹1,499 to you by UPI."
    )
    const went = { amount_paise: 149_900 as never, started_on: "2026-10-20", by_upi: true as const }
    expect(parted({ refunds: [went, online], refund_by_upi_paise: 0 as never }).owed).toBe(
      "We've started a refund of ₹1,598 back to the account you paid from."
    )
    const marked = { stage: "cancelled" as const, refund_by_upi_paise: 115_000 as never }
    expect(totalWords({ ...codOrderView(null), ...marked }).owed).toBe(
      "You paid ₹1,150, and all of it goes back to you by UPI."
    )
  })

  // The store's own (ADR 0205): ₹250 of ₹4,912.63 had gone back before the order was cancelled.
  it("names what went back earlier and what goes back now, and never that all of it has just started", () => {
    const refund = (amount: number, started_on: string) => ({
      amount_paise: amount as never,
      started_on,
    })
    const [first, rest] = [refund(25_000, "2026-10-24"), refund(466_263, "2026-10-31")]
    const cancelled = (over: Partial<OrderViewDTO>, base = prepaid) =>
      totalWords({
        ...base,
        ...{ stage: "cancelled", refund_earlier_paise: 25_000 as never, refunds: [first] },
        ...over,
      })
    expect(cancelled({ refunds: [first, rest] })).toEqual({
      label: "Total, cancelled",
      owed: "We sent back ₹250 earlier. We've started a refund of the other ₹4,662.63, back to the account you paid from. It should reach you within 5 to 7 working days.",
    })
    expect(cancelled({ refund_owed_paise: 466_263 as never }).owed).toBe(
      "We sent back ₹250 earlier. The refund of the other ₹4,662.63 hasn't started yet. It goes to the account you paid from. We'll email you as soon as it has started."
    )
    const byUpi = { ...refund(149_900, "2026-10-20"), by_upi: true as const }
    expect(
      cancelled({ refunds: [byUpi, first, rest], refund_by_upi_paise: 10_000 as never }).owed
    ).toBe(
      "We sent back ₹250 earlier. We've started a refund of ₹4,662.63, back to the account you paid from. It should reach you within 5 to 7 working days. We'll send the other ₹100 to you by UPI."
    )
    const all = refund(491_263, "2026-10-24")
    expect(cancelled({ refunds: [all], refund_earlier_paise: 491_263 as never }).owed).toBe(
      "We sent back everything you paid, ₹4,912.63, earlier."
    )
    expect(cancelled({ refund_owed_paise: 466_263 as never }, codOrderView(null)).owed).toBe(
      "We sent back ₹250 earlier. The refund of the other ₹4,662.63 hasn't started yet. It goes to you by UPI. We'll email you as soon as it has started."
    )
  })
})

describe("orderSums", () => {
  /** Two pieces of ₹550 with ₹99 of delivery: ₹1,199 charged. */
  const twoPieces = (over: Partial<OrderViewDTO> = {}): OrderViewDTO =>
    orderView({
      items: [
        { ...prepaid.items[0]!, unit_paise: 55_000 as never, total_paise: 55_000 as never },
        {
          ...prepaid.items[0]!,
          title: "Kantha diary",
          unit_paise: 55_000 as never,
          total_paise: 55_000 as never,
        },
      ],
      totals: {
        subtotal_paise: 110_000 as never,
        discount_paise: 0 as never,
        delivery_paise: 9_900 as never,
        total_paise: 119_900 as never,
      },
      ...over,
    })

  /** One piece of ₹600 with ₹99 of delivery, delivered: ₹699 charged. */
  const onePiece = (over: Partial<OrderViewDTO> = {}): OrderViewDTO =>
    deliveredOrderView({
      items: [{ ...prepaid.items[0]!, unit_paise: 60_000 as never, total_paise: 60_000 as never }],
      totals: {
        subtotal_paise: 60_000 as never,
        discount_paise: 0 as never,
        delivery_paise: 9_900 as never,
        total_paise: 69_900 as never,
      },
      ...over,
    })

  const refund = (paise: number, startedOn: string) => ({
    amount_paise: paise as never,
    started_on: startedOn,
  })

  it("keeps a cancelled online order's total at what was charged, with the refund of all of it on its own line and in the sentence", () => {
    const cancelled = twoPieces({ stage: "cancelled", refunds: [refund(119_900, "2026-10-31")] })
    expect(orderSums(cancelled)).toEqual({
      rows: [
        { label: "Subtotal", amount: "₹1,100" },
        { label: "Delivery", amount: "₹99" },
      ],
      total: { label: "Total, cancelled", amount: "₹1,199" },
      refunds: [{ label: `Refund started 31${NBSP}October`, amount: "−₹1,199" }],
      owed: "We've started a refund of everything you paid, ₹1,199, back to the account you paid from. It should reach you within 5 to 7 working days of the cancellation.",
    })
    expect(orderPlacedLine(cancelled)).toBe(
      `Placed Saturday 3${NBSP}October, paid online. 2 pieces, ₹1,199.`
    )
  })

  it("names each refund of a delivered online order on its own line under the total paid, the oldest first", () => {
    const refunded = onePiece({
      refunds: [refund(10_000, "2026-10-31"), refund(5_000, "2026-11-02")],
    })
    expect(orderSums(refunded)).toEqual({
      rows: [
        { label: "Subtotal", amount: "₹600" },
        { label: "Delivery", amount: "₹99" },
      ],
      total: { label: "Total paid", amount: "₹699" },
      refunds: [
        { label: `Refund started 31${NBSP}October`, amount: "−₹100" },
        { label: `Refund started 2${NBSP}November`, amount: "−₹50" },
      ],
      owed: null,
    })
    expect(orderPlacedLine(refunded)).toBe(
      `Placed Saturday 3${NBSP}October, paid online. 1 piece, ₹699.`
    )
  })

  it("names the UPI refund the operator records for a delivered cash-on-delivery order under the cash paid", () => {
    const refunded = onePiece({ payment_method: "cod", refunds: [refund(50_000, "2026-10-31")] })
    expect(orderSums(refunded)).toMatchObject({
      total: { label: "Paid in cash", amount: "₹699" },
      refunds: [{ label: `Refund started 31${NBSP}October`, amount: "−₹500" }],
      owed: null,
    })
  })

  it("adds nothing under the total of an order never refunded, its promotion still a discount", () => {
    expect(orderSums(prepaid)).toEqual({
      rows: [
        { label: "Subtotal", amount: "₹5,100" },
        { label: "Discount", amount: "−₹187.37" },
        { label: "Delivery", amount: "Free" },
      ],
      total: { label: "Total paid", amount: "₹4,912.63" },
      refunds: [],
      owed: null,
    })
    expect(orderSums({ ...codOrderView(null), stage: "cancelled" })).toMatchObject({
      total: { label: "Total, cancelled", amount: "₹4,912.63" },
      refunds: [],
      owed: "Nothing to pay.",
    })
  })
})

describe("orderWhatsAppHref", () => {
  it("opens the stall's WhatsApp with the order's number written in", () => {
    expect(orderWhatsAppHref(1042)).toBe("https://wa.me/917477793196?text=Order%20AK-1042%3A%20")
  })
})

// The order link (ADR 0145). The order cookie's case is the old store's lib/medusa/cookies.test.ts
// case, whole: this store names each cookie beside its own rule. The rest are the store's own.
describe("orderCookie", () => {
  it("is __Host-ak_order for 24 hours on HTTPS, and ak_order over plain HTTP", () => {
    expect(orderCookie("https://artisankatha.com")).toEqual({
      name: "__Host-ak_order",
      options: { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 86_400 },
    })
    expect(orderCookie("http://storefront.localhost:8080")).toMatchObject({
      name: "ak_order",
      options: { secure: false, maxAge: 86_400 },
    })
  })

  it("names no domain, so the cookie stays on the host that set it", () => {
    expect(orderCookie("https://artisankatha.com").options).not.toHaveProperty("domain")
  })
})

describe("isOrderLinkToken", () => {
  it("takes a payload and a signature in base64url with one dot between, and nothing else", () => {
    expect(isOrderLinkToken("eyJvIjoib3JkZXJfMDEifQ.Zm9vYmFyLV9zaWduYXR1cmU")).toBe(true)
    for (const text of [
      "",
      "forged",
      "a.b.c",
      "body.",
      ".sig",
      "body.sig/x",
      "../admin",
      "a b.c",
    ]) {
      expect(isOrderLinkToken(text)).toBe(false)
    }
  })
})

describe("whatHappensNext", () => {
  it("says what happens next while the order can still be cancelled, and nothing once it can't", () => {
    expect(whatHappensNext(prepaid)).toEqual([
      "We pack your order and email you when it's on its way, with the courier's tracking link.",
      `You can cancel until your order is packed, or ask for a return once it arrives. Write to us with order number AK-1042. We're here ${BUSINESS.support.hours}.`,
    ])
    expect(whatHappensNext(codOrderView(null))).not.toBeNull()
    for (const order of [
      packedOrderView(),
      shippedOrderView(),
      deliveredOrderView(),
      orderView({ stage: "cancelled" }),
    ]) {
      expect(whatHappensNext(order)).toBeNull()
    }
  })
})

// The store's own (ADR 0206), in the owner's words: the courier couldn't deliver the parcel.
describe("an order whose parcel comes back", () => {
  const today = "2026-10-12"
  const online = returningOrderView()
  const nothingOwed = returningOrderView({ refund_owed_paise: undefined })
  const cash: OrderViewDTO = {
    ...nothingOwed,
    payment_method: "cod",
    cod_confirmed_at: "2026-10-04T06:30:00.000Z",
  }
  const started = { amount_paise: 491_263 as never, started_on: "2026-10-31" }
  const back = (order: OrderViewDTO): OrderViewDTO => ({ ...order, stage: "returned" })

  it("says that it is coming back and then that it came back, on its page and on Your orders", () => {
    expect(nextStep(cash, today)).toMatchObject({ title: "Coming back to us", icon: "truck" })
    expect(nextStep(back(cash), today)).toMatchObject({ title: "Came back to us", icon: "ban" })
    expect(orderRowWords(online).standing).toBe("Coming back to us.")
    expect(orderRowWords(back(online)).standing).toBe("Came back to us.")
  })

  it("asks nothing of a cash order", () => {
    for (const order of [cash, back(cash)]) {
      expect(nextStep(order, today).body).toBe(
        "The courier couldn't deliver your parcel. You have nothing to pay."
      )
      expect(totalWords(order)).toEqual({
        ...{ label: "Total, cancelled", owed: "You have nothing to pay." },
      })
      expect(codCallout(order)).toBeNull()
    }
  })

  it("says where the refund of an order paid online stands: what is still to come, and then that it has started", () => {
    const body = (order: OrderViewDTO) => nextStep(order, today).body
    expect(body(online)).toBe(
      "The courier couldn't deliver your parcel. We'll refund ₹4,912.63 to the account you paid from."
    )
    // A part that went back before, or all but the delivery: what is left is still to come.
    const part = { refunds: [{ ...started, amount_paise: 481_363 as never }] }
    expect(body(back({ ...online, ...part, refund_owed_paise: 9_900 as never }))).toBe(
      "The courier couldn't deliver your parcel. We'll refund ₹99 to the account you paid from."
    )
    expect(body(back({ ...nothingOwed, refunds: [started] }))).toBe(
      "The courier couldn't deliver your parcel. We've started a refund of ₹4,912.63 back to the account you paid from. It should reach you within 5 to 7 working days."
    )
    expect(totalWords(online)).toEqual({
      label: "Total, cancelled",
      owed: "We'll refund ₹4,912.63 to the account you paid from.",
    })
  })

  it("promises no day, shows no step and offers no way to follow it, though a scan had said delivered", () => {
    const delivered = { steps: deliveredOrderView().steps, parcel: shippedOrderView().parcel }
    for (const order of [cash, online, back(cash), back({ ...online, ...delivered })]) {
      expect(everySteps(order)).toBeNull()
      expect(nextStep(order, today).action).toBeNull()
      expect(helpWords(order, today)).toEqual({
        rules: [],
        write: `Message us with order number AK-1042 if anything is unclear. We're here ${BUSINESS.support.hours}.`,
      })
    }
    expect(orderLead(online)).toBe("Coming back to us. The courier couldn't deliver your parcel.")
    expect(orderLead(back(cash))).toBe("Came back to us. The courier couldn't deliver your parcel.")
  })
})
