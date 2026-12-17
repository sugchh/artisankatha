import { describe, expect, it } from "vitest"

import { COD_TURNSTILE_ACTION, PaymentAttemptBody, TURNSTILE_TOKEN_HEADER } from "./payment-attempt"

// The store's own cases for the body of POST /store/carts/:id/payment-attempts (ADR 0100).
describe("PaymentAttemptBody", () => {
  it("takes cash on delivery and the total the page showed, in whole paise", () => {
    expect(PaymentAttemptBody.parse({ provider: "cod", total_paise: 84_900 })).toEqual({
      provider: "cod",
      total_paise: 84_900,
    })
  })

  it("refuses another way to pay, a total that isn't whole paise, and anything else", () => {
    for (const body of [
      { provider: "razorpay", total_paise: 84_900 },
      { provider: "cod" },
      { provider: "cod", total_paise: 849.5 },
      { provider: "cod", total_paise: -1 },
      { provider: "cod", total_paise: "84900" },
      { provider: "cod", total_paise: 84_900, cart_id: "cart_01" },
    ]) {
      expect(PaymentAttemptBody.safeParse(body).success).toBe(false)
    }
  })

  // The old payment-attempts.test.ts's case for the security check, at this file's path.
  it("names the header and the action of a cash-on-delivery placement's bot check (04 D.3, F.8)", () => {
    expect(TURNSTILE_TOKEN_HEADER).toBe("x-turnstile-token")
    // Siteverify checks the action the widget rendered with: letters,
    // digits, underscores and dashes, at most 32 characters.
    expect(COD_TURNSTILE_ACTION).toMatch(/^[A-Za-z0-9_-]{1,32}$/)
  })
})
