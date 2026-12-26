import { describe, expect, it } from "vitest"

import { attemptAnswer as attempt } from "@/lib/order.fixtures"

import {
  CONFIRMING_POLL,
  attemptOutcome,
  confirmingAnswer,
  confirmingLead,
  confirmingPagePath,
  confirmingPollPath,
  confirmingSteps,
  endedNotice,
  headingOf,
  payingCookie,
  titleOf,
} from "./confirming"

// Where an attempt stands for the payment-confirming state, and what its
// poll is told (04 E.3, E.4.8): an attempt that may still complete keeps it
// polling, a converted one names its order's page, and every other outcome
// stops it, each with a sentence of its own on the page.
//
// The old store's confirming.test.ts. Its changes: an outcome is a kind, and a placed one carries
// its order's page, which the poll's answer is made from; and an attempt's order is its id alone,
// and its page is /order/confirmed/<order id> (ADR 0138). The cases for the page's address, its
// headings and titles, and the notices with their amount are the store's.

describe("attemptOutcome", () => {
  it("reads every status the attempt can have", () => {
    const kind = (over: Parameters<typeof attempt>[0]) => attemptOutcome(attempt(over)).kind
    expect(kind({ status: "active" })).toBe("confirming")
    expect(kind({ status: "settling" })).toBe("confirming")
    // A lapsed or superseded attempt can still be paid, late.
    expect(kind({ status: "expired", end_reason: "lapsed" })).toBe("confirming")
    expect(kind({ status: "expired", end_reason: "abandoned" })).toBe("unpaid")
    expect(attemptOutcome(attempt({ status: "converted", order: { id: "order_1" } }))).toEqual({
      kind: "placed",
      orderPath: "/order/confirmed/order_1",
    })
    expect(kind({ status: "converted", order: null })).toBe("missing")
    expect(kind({ status: "refund_pending" })).toBe("refunding")
    // Razorpay refused the refund: the operator re-drives it, so it is still being refunded.
    expect(kind({ status: "refund_failed" })).toBe("refunding")
    expect(kind({ status: "refunded" })).toBe("refunded")
    expect(attemptOutcome(null).kind).toBe("missing")
  })
})

describe("an attempt whose order exists while its money is still being taken", () => {
  // The store's own (ADR 0190): Razorpay only authorized the payment, and the order stands.
  it("is placed, though the attempt is still settling", () => {
    const settling = attempt({ status: "settling", order: { id: "order_1" } })
    expect(attemptOutcome(settling)).toEqual({
      kind: "placed",
      orderPath: "/order/confirmed/order_1",
    })
  })
})

describe("confirmingAnswer", () => {
  const answerFor = (over: Parameters<typeof attempt>[0]) =>
    confirmingAnswer(attemptOutcome(attempt(over)))

  it("keeps polling while the payment may still complete", () => {
    for (const status of ["active", "settling", "expired"] as const) {
      expect(answerFor({ status })).toEqual({ state: "confirming" })
    }
  })

  it("names the order's page once the attempt has converted", () => {
    expect(answerFor({ status: "converted", order: { id: "order_1" } })).toEqual({
      state: "placed",
      href: "/order/confirmed/order_1",
    })
  })

  it("stops for an attempt that ended without an order, or one that is not the caller's", () => {
    for (const status of ["refund_pending", "refunded", "refund_failed"] as const) {
      expect(answerFor({ status })).toEqual({ state: "ended" })
    }
    expect(answerFor({ status: "expired", end_reason: "abandoned" })).toEqual({ state: "ended" })
    expect(answerFor({ status: "converted", order: null })).toEqual({ state: "ended" })
    expect(confirmingAnswer(attemptOutcome(null))).toEqual({ state: "ended" })
  })
})

describe("the poll", () => {
  it("asks every three seconds for a minute, at the attempt's own path", () => {
    expect(CONFIRMING_POLL).toEqual({ intervalMs: 3_000, windowMs: 60_000 })
    expect(confirmingPollPath("pa_01K/..")).toBe("/api/attempts/pa_01K%2F..")
  })
})

// The store's own: the checkout goes to the page with the attempt in its query.
describe("the page's address", () => {
  it("names the attempt in its query, written as a query value", () => {
    expect(confirmingPagePath("pa_01JDRYAZQ4H5NB6V2W3X4Y5Z6B")).toBe(
      "/order/confirmed/pending?attempt=pa_01JDRYAZQ4H5NB6V2W3X4Y5Z6B"
    )
    expect(confirmingPagePath("pa_1&next=/x")).toBe(
      "/order/confirmed/pending?attempt=pa_1%26next%3D%2Fx"
    )
  })
})

// The store's own: one heading for each outcome, which the tab's title follows (ADR 0138).
describe("each outcome's heading and title", () => {
  it("says what happened, and shortens only the confirming one for the tab", () => {
    const cases = [
      [attempt(), "We're confirming your payment", "Confirming your payment"],
      [
        attempt({ status: "converted", order: { id: "order_1" } }),
        "Your payment is through",
        "Your payment is through",
      ],
      [attempt({ status: "refund_pending" }), "We're refunding this payment", null],
      [attempt({ status: "refunded" }), "We've refunded this payment", null],
      [
        attempt({ status: "expired", end_reason: "abandoned" }),
        "This payment didn't complete",
        null,
      ],
      [null, "This payment isn't in this account", null],
    ] as const
    for (const [read, heading, title] of cases) {
      const outcome = attemptOutcome(read)
      expect(headingOf(outcome)).toBe(heading)
      expect(titleOf(outcome)).toBe(title ?? heading)
    }
  })

  it("says how much goes back for a refund, and never that the payment failed", () => {
    const paid = attempt()
    expect(endedNotice("refunding", paid)).toBe(
      "It couldn't become an order, so ₹1,349 goes back to the account you paid from. You'll have it within 5 to 7 working days. We'll email you the details."
    )
    expect(endedNotice("refunded", paid)).toBe(
      "It couldn't become an order, so ₹1,349 went back to the account you paid from. Your bank may take 5 to 7 working days to show it."
    )
    expect(endedNotice("unpaid", paid)).toBe(
      "If any money left your account, it comes back within 5 to 7 working days."
    )
    for (const kind of ["refunding", "refunded", "unpaid"] as const) {
      expect(endedNotice(kind, paid)).not.toMatch(/fail/i)
    }
  })

  // The store's own (ADR 0200).
  it("says that a refund that Razorpay hasn't taken yet takes longer, and that an email comes when it goes", () => {
    const delayed = attempt({ status: "refund_failed", refund_delayed: true })
    expect(attemptOutcome(delayed)).toEqual({ kind: "refunding" })
    expect(endedNotice("refunding", delayed)).toBe(
      "Your refund of ₹1,349 is taking longer than usual. We're on it, and we'll email you when it goes."
    )
  })

  // The store's own (ADR 0205).
  it("says that a payment goes back, or went, since the shopper chose cash, and that its refund takes longer in the words of any other", () => {
    const refund_reason = "paid_in_cash_instead"
    const replaced = attempt({ status: "refund_pending", refund_reason })
    expect(endedNotice("refunding", replaced)).toBe(
      "You chose cash on delivery after paying online, so we're refunding your ₹1,349 online payment. It goes back to the account you paid from. You'll have it within 5 to 7 working days. We'll email you the details."
    )
    expect(endedNotice("refunded", { ...replaced, status: "refunded" })).toBe(
      "You chose cash on delivery after paying online, so your ₹1,349 online payment went back to the account you paid from. Your bank may take 5 to 7 working days to show it."
    )
    const delayed = attempt({ status: "refund_failed", refund_reason, refund_delayed: true })
    expect(endedNotice("refunding", delayed)).toMatch(/^Your refund of ₹1,349 is taking longer/)
  })
})

describe("the words while the payment is confirmed (05 §8.10; boards 4.15, 6.17)", () => {
  it("says the payment reached the store, that it is being made sure of, and that an email follows either way", () => {
    expect(confirmingLead(attempt())).toBe(
      "Your payment of ₹1,349 reached us. We're making sure it's complete, and we'll email you either way."
    )
  })

  it("tracks it in three steps on a phone: the payment reached, being confirmed now, the order opening with its email", () => {
    expect(confirmingSteps("asha@example.com")).toEqual([
      { key: "paid", name: "Payment reached us", detail: "Paid online", state: "done" },
      {
        key: "confirming",
        name: "Confirming it now",
        detail: "No need to pay again",
        state: "current",
      },
      {
        key: "opens",
        name: "Your order opens",
        detail: "With its number, and a copy to asha@example.com",
        state: "upcoming",
      },
    ])
    expect(confirmingSteps(null)[2]!.detail).toBe("With its number, and a copy by email")
  })
})

// The store's own (ADR 0204).
describe("the cookie of a payment that Pay started", () => {
  it("is hidden from scripts, stays on this site and lasts an hour", () => {
    expect(payingCookie("http://localhost:3000")).toEqual({
      name: "ak_paying",
      options: { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 3_600 },
    })
  })

  it("is Secure, under the __Host- prefix, on an https site", () => {
    const { name, options } = payingCookie("https://store.example")

    expect(name).toBe("__Host-ak_paying")
    expect(options.secure).toBe(true)
  })
})
