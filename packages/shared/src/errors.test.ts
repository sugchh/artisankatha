import { describe, expect, it } from "vitest"

import { COD_REFUSAL_REASONS } from "./cod"
import {
  ERROR_CODES,
  cashRefusedAlone,
  customerMessage,
  errorCodeOf,
  isErrorCode,
  type ErrorCode,
} from "./errors"

// The cases of the old errors.test.ts that the stock refusal's codes meet, at the old file's path,
// and cases of the store's own. Register's answer by how an account signs in came with Google
// (lesson 119). The rest of that file comes with each code's lesson: Sign in, the payment hold, the
// reasons cash on delivery is refused, the Blog and the reviews.
describe("error codes", () => {
  it("recognises the table's own codes, and not a name every object has", () => {
    expect(isErrorCode("insufficient_inventory")).toBe(true)
    expect(isErrorCode("toString")).toBe(false)
    expect(isErrorCode(42)).toBe(false)
  })

  it("keeps internal service names out of the customer copy", () => {
    for (const code of Object.keys(ERROR_CODES) as (keyof typeof ERROR_CODES)[]) {
      expect(customerMessage(code)).not.toMatch(
        /medusa|razorpay|shiprocket|\bses\b|turnstile|redis/i
      )
    }
  })

  it("reads a refusal's code back from its status and its copy, which is all the SDK's error keeps", () => {
    for (const code of Object.keys(ERROR_CODES) as ErrorCode[]) {
      expect(errorCodeOf(ERROR_CODES[code].status, customerMessage(code))).toBe(code)
    }
    expect(errorCodeOf(400, customerMessage("insufficient_inventory"))).toBe(
      "insufficient_inventory"
    )
    // Medusa's own wording for a refusal outside the convention names no code.
    expect(errorCodeOf(400, "Some variant does not have the required inventory")).toBeUndefined()
    // The copy under another status is not that code's answer.
    expect(errorCodeOf(409, customerMessage("insufficient_inventory"))).toBeUndefined()
  })

  it("asks a shopper whose security check failed to try again (ADR 0135)", () => {
    expect(customerMessage("turnstile_failed")).toBe(
      "We couldn't check that you're a person. Please try again."
    )
    expect(ERROR_CODES.turnstile_failed.status).toBe(403)
  })

  it("answers Register plainly by how the email's account signs in", () => {
    expect(customerMessage("account_exists", { sign_in: "password" })).toBe(
      "There's already an account with this email. Sign in, or set a new password."
    )
    expect(customerMessage("account_exists")).toBe(
      "There's already an account with this email. Sign in, or set a new password."
    )
    expect(customerMessage("account_exists", { sign_in: "google" })).toBe(
      "This email signs in with Google."
    )
    expect(errorCodeOf(409, "This email signs in with Google.")).toBe("account_exists")
    expect(errorCodeOf(400, "This email signs in with Google.")).toBeUndefined()
  })

  // The store's own case (ADR 0194), in the owner's words of 24 December 2026.
  it("says that a piece is gone where none of it is left, and keeps the smaller number for where one can be typed", () => {
    const gone =
      "A piece in your bag is no longer available. Go back to your bag to take it out, then order the rest."
    expect(customerMessage("insufficient_inventory", { reason: "gone" })).toBe(gone)
    expect(errorCodeOf(400, gone)).toBe("insufficient_inventory")
    expect(errorCodeOf(409, gone)).toBeUndefined()
    expect(customerMessage("insufficient_inventory")).toBe(
      "We don't have that many of this piece. Try a smaller number."
    )
  })

  it("tells the pause after three holds an hour from a limit on tries, though nobody can say from when", () => {
    const paused = "We can hold pieces for you 3 times an hour while you pay."
    expect(customerMessage("rate_limited", { reason: "holds_an_hour" })).toBe(paused)
    expect(errorCodeOf(429, paused)).toBe("rate_limited")
    expect(customerMessage("rate_limited")).toBe(
      "That's a lot of tries. Wait a moment, then try again."
    )
  })

  it("names a payment that is open for another bag, though nobody can say until when", () => {
    const open = "You have another payment open. Finish it, or try again in 10 minutes."
    expect(customerMessage("rate_limited", { reason: "payment_open" })).toBe(open)
    expect(errorCodeOf(429, open)).toBe("rate_limited")
  })

  // The store's own case (ADR 0100). The old store answers every reason as cod_not_available, with
  // the reason in details that the SDK drops (the old store's Issue 368). Here each reason is a
  // code, so its sentence reaches the page.
  it("names each reason a cash order is refused, in the shopper's words", () => {
    const codes = [
      "cod_disabled",
      "piece_not_eligible",
      "order_over_limit",
      "cod_unavailable_at_pincode",
      "serviceability_unavailable",
      "phone_invalid",
      "sign_in_required",
      "total_changed",
    ] as const
    expect(codes.map((code) => [code, ERROR_CODES[code].status, customerMessage(code)])).toEqual([
      ["cod_disabled", 422, "Cash on delivery isn't offered at the moment. Please pay online."],
      [
        "piece_not_eligible",
        422,
        "One piece in your bag can't be paid for on delivery, so this order needs paying online.",
      ],
      [
        "order_over_limit",
        422,
        "Cash on delivery is for orders up to ₹5,000, so please pay online for this one.",
      ],
      [
        "cod_unavailable_at_pincode",
        422,
        "Cash on delivery isn't available at this PIN code. Please pay online.",
      ],
      [
        "serviceability_unavailable",
        422,
        "We can't check cash on delivery for this PIN code just now. Pay online, or try again in a few minutes.",
      ],
      [
        "phone_invalid",
        422,
        "Cash on delivery needs a 10-digit Indian mobile number, so we can confirm your order by phone.",
      ],
      ["sign_in_required", 403, "Please sign in again to order. Your bag is still here."],
      ["total_changed", 409, "Your total has changed. Check it, then place your order again."],
    ])
  })

  // Both ways to pay can be closed at once (ADR 0204).
  it("says why cash on delivery is refused without a word of paying online, for a shopper who can't", () => {
    expect(COD_REFUSAL_REASONS.map(cashRefusedAlone)).toEqual([
      "Cash on delivery isn't offered at the moment.",
      "One piece in your bag can't be paid for on delivery.",
      "Cash on delivery is for orders up to ₹5,000.",
      "Up to 3 cash on delivery orders can be on their way to one account or mobile number.",
      "Cash on delivery isn't available at this PIN code.",
      "We can't check cash on delivery for this PIN code just now. Try again in a few minutes.",
      "Cash on delivery needs a 10-digit Indian mobile number, so we can confirm your order by phone.",
    ])
  })

  // The store's own case: a PIN code that no courier serves is refused whichever way the shopper
  // pays, in the old store's words.
  it("refuses a PIN code no courier serves with 422, and says it of this way to pay", () => {
    expect(ERROR_CODES.unserviceable_pincode.status).toBe(422)
    expect(customerMessage("unserviceable_pincode")).toBe(
      "We can't deliver to this PIN code if you pay this way."
    )
  })

  // The store's own case (ADR 0194): two promotions together can leave nothing to pay.
  it("refuses a bag that nothing is left to pay of with 422, and says what to do", () => {
    expect(ERROR_CODES.nothing_to_pay.status).toBe(422)
    expect(customerMessage("nothing_to_pay")).toBe(
      "Nothing is left to pay for this bag, so we can't take the order here. Message us, and we'll help."
    )
  })

  // The store's own case (ADR 0111): the facts form's refusal of a SKU that another variant holds.
  it("refuses a SKU that another variant holds with 409, and says what to do", () => {
    expect(ERROR_CODES.sku_taken.status).toBe(409)
    expect(customerMessage("sku_taken")).toBe(
      "That SKU is already in use. Take the suggested SKU or type another."
    )
  })
})
