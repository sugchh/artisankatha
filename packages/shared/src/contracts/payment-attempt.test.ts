import { describe, expect, it } from "vitest"

import { PaymentAttemptBody } from "./payment-attempt"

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
})
