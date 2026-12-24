import { describe, expect, it } from "vitest"

import {
  COD_TURNSTILE_ACTION,
  PaymentAttemptBody,
  PaymentAttemptConfirmBody,
  PaymentAttemptResponse,
  SIGNATURE_REFUSED,
  TURNSTILE_TOKEN_HEADER,
  attemptNotFound,
} from "./payment-attempt"

// The old payment-attempts.test.ts, at this file's path. The body also carries the total the page
// showed (ADR 0100); the session, not a cart header, says whose cart it is (ADR 0098); and the
// order is named by its id, with no token: only an account checks out, and the order's link is
// the emails' (ADR 0145).
describe("PaymentAttemptBody", () => {
  it("takes one of the two providers with the total the page showed, in whole paise, and nothing else", () => {
    for (const provider of ["razorpay", "cod"] as const) {
      expect(PaymentAttemptBody.parse({ provider, total_paise: 84_900 })).toEqual({
        provider,
        total_paise: 84_900,
      })
    }
    for (const body of [
      { provider: "paytm", total_paise: 84_900 },
      { provider: "cod" },
      {},
      { provider: "cod", total_paise: 849.5 },
      { provider: "cod", total_paise: -1 },
      { provider: "razorpay", total_paise: "84900" },
      { provider: "cod", total_paise: 84_900, cart_id: "cart_01" },
    ]) {
      expect(PaymentAttemptBody.safeParse(body).success).toBe(false)
    }
  })

  it("names the header and the action of a cash-on-delivery placement's bot check (04 D.3, F.8)", () => {
    expect(TURNSTILE_TOKEN_HEADER).toBe("x-turnstile-token")
    // Siteverify checks the action the widget rendered with: letters,
    // digits, underscores and dashes, at most 32 characters.
    expect(COD_TURNSTILE_ACTION).toMatch(/^[A-Za-z0-9_-]{1,32}$/)
  })
})

describe("PaymentAttemptConfirmBody", () => {
  const fields = {
    razorpay_order_id: "order_1",
    razorpay_payment_id: "pay_1",
    razorpay_signature: "ab12",
  }

  it("takes Checkout's three fields together, or nothing at all", () => {
    expect(PaymentAttemptConfirmBody.parse(fields)).toEqual(fields)
    expect(PaymentAttemptConfirmBody.parse({})).toEqual({})
  })

  it("refuses a partial set of fields and anything else", () => {
    expect(PaymentAttemptConfirmBody.safeParse({ razorpay_order_id: "order_1" }).success).toBe(
      false
    )
    expect(PaymentAttemptConfirmBody.safeParse({ ...fields, razorpay_signature: "" }).success).toBe(
      false
    )
    expect(PaymentAttemptConfirmBody.safeParse({ cart_id: "cart_1" }).success).toBe(false)
  })
})

// The store's own (ADR 0150): the storefront reads the two back from the backend's answer.
describe("a refused confirm", () => {
  it("says which attempt isn't the caller's, or that Razorpay didn't sign the fields", () => {
    expect(attemptNotFound("pa_01")).toBe("Payment attempt with id 'pa_01' not found")
    expect(SIGNATURE_REFUSED).toBe("Invalid Razorpay payment signature")
  })
})

describe("PaymentAttemptResponse", () => {
  const razorpay = { key_id: "rzp_test_abc", order_id: "order_1", amount: 149_900, currency: "INR" }
  const active = {
    attempt_id: "pa_01",
    cart_id: "cart_01",
    provider: "razorpay",
    status: "active",
    end_reason: null,
    expires_at: "2026-10-03T09:40:00.000Z",
    amount_paise: 149_900,
    late: false,
    razorpay,
    order: null,
  }

  it("accepts a live prepaid attempt with its Checkout options, a superseded one and a converted one with its order", () => {
    expect(PaymentAttemptResponse.parse(active)).toEqual(active)
    expect(
      PaymentAttemptResponse.parse({
        ...active,
        status: "expired",
        end_reason: "superseded",
        razorpay: null,
      })
    ).toMatchObject({ status: "expired", end_reason: "superseded", razorpay: null })
    expect(
      PaymentAttemptResponse.parse({
        ...active,
        status: "converted",
        late: true,
        razorpay: null,
        order: { id: "order_01" },
      })
    ).toMatchObject({ status: "converted", late: true, order: { id: "order_01" } })
  })

  it("accepts a cash-on-delivery attempt, which has no Checkout options", () => {
    expect(
      PaymentAttemptResponse.parse({ ...active, provider: "cod", razorpay: null })
    ).toMatchObject({ provider: "cod", razorpay: null })
  })

  it("refuses a deadline that is not an instant, a fractional amount, an unknown status, a non-INR Checkout and an order without its id", () => {
    expect(PaymentAttemptResponse.safeParse({ ...active, expires_at: "soon" }).success).toBe(false)
    expect(PaymentAttemptResponse.safeParse({ ...active, amount_paise: 1499.5 }).success).toBe(
      false
    )
    expect(PaymentAttemptResponse.safeParse({ ...active, status: "paid" }).success).toBe(false)
    expect(
      PaymentAttemptResponse.safeParse({ ...active, razorpay: { ...razorpay, currency: "USD" } })
        .success
    ).toBe(false)
    expect(PaymentAttemptResponse.safeParse({ ...active, order: {} }).success).toBe(false)
  })
})
