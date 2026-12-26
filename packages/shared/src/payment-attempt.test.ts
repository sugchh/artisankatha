import { describe, expect, it } from "vitest"

import { paise } from "./money"
import { PAYMENT_PROVIDERS } from "./payment"
import {
  ATTEMPT_END_REASONS,
  PAYMENT_ATTEMPT_STATUSES,
  PAYMENT_HOLD_MINUTES,
  REFUND_STATUSES,
  REFUND_WORKING_DAYS,
  SETTLEABLE_STATUSES,
  attemptMaySettle,
  isPayable,
  paidInCashSentence,
} from "./payment-attempt"

// The old payment-attempt.test.ts. Its case for the ways of paying's names stays with the
// storefront's lib/payment.ts, which names them.
describe("the payment attempt's vocabulary", () => {
  it("holds the pieces for ten minutes (04 binding fact 7)", () => {
    expect(PAYMENT_HOLD_MINUTES).toBe(10)
  })

  it("names the two providers, the seven statuses and the three end reasons of 03 §5.3", () => {
    expect([...PAYMENT_PROVIDERS]).toEqual(["razorpay", "cod"])
    expect([...PAYMENT_ATTEMPT_STATUSES]).toEqual([
      "active",
      "settling",
      "converted",
      "expired",
      "refund_pending",
      "refunded",
      "refund_failed",
    ])
    expect([...ATTEMPT_END_REASONS]).toEqual(["superseded", "lapsed", "abandoned"])
  })
})

describe("which attempts a payment can still settle", () => {
  it("names the holding statuses and an expired attempt a late payment can still reach", () => {
    expect([...SETTLEABLE_STATUSES]).toEqual(["active", "settling", "expired"])
    expect(attemptMaySettle({ status: "active", end_reason: null })).toBe(true)
    expect(attemptMaySettle({ status: "settling", end_reason: null })).toBe(true)
    expect(attemptMaySettle({ status: "expired", end_reason: "lapsed" })).toBe(true)
    expect(attemptMaySettle({ status: "expired", end_reason: "superseded" })).toBe(true)
  })

  it("never settles an abandoned attempt, one with an order, or one being refunded", () => {
    expect(attemptMaySettle({ status: "expired", end_reason: "abandoned" })).toBe(false)
    for (const status of ["converted", "refund_pending", "refunded", "refund_failed"] as const) {
      expect(attemptMaySettle({ status, end_reason: null })).toBe(false)
    }
  })
})

// The store's own (ADR 0205), in the owner's words.
describe("a payment whose bag became a cash order", () => {
  it("goes back since the shopper chose cash, with its amount", () => {
    expect(paidInCashSentence(paise(155_000))).toBe(
      "You chose cash on delivery after paying online, so we're refunding your ₹1,550 online payment."
    )
  })
})

describe("how long a refund takes", () => {
  it("states the banks' window for a refund at normal speed", () => {
    expect(REFUND_WORKING_DAYS).toBe("5 to 7 working days")
  })

  it("records a refund in Razorpay's own three statuses", () => {
    expect([...REFUND_STATUSES]).toEqual(["pending", "processed", "failed"])
  })
})

// The store's own (ADR 0194).
describe("isPayable", () => {
  it("is an order of ₹1 or more, the least that Razorpay takes", () => {
    expect(isPayable(paise(100))).toBe(true)
    expect(isPayable(paise(99))).toBe(false)
    expect(isPayable(paise(0))).toBe(false)
  })
})
