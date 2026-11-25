import { describe, expect, it } from "vitest"

import { askedClaim, toHandoff } from "./razorpay"

const prefill = { name: "Asha Rao", email: "asha@example.com", contact: "+919876543210" }

describe("toHandoff", () => {
  const data = { key_id: "rzp_test_1", razorpay_order_id: "order_1", amount: 84900 }

  it("hands the window the key's id, the order and the amount, and nothing else", () => {
    const kept = { ...data, currency: "INR", client: { razorpay_payment_id: "pay_1" } }
    expect(toHandoff(kept, prefill)).toEqual({
      key: "rzp_test_1",
      order_id: "order_1",
      amount: 84900,
      currency: "INR",
      prefill,
    })
  })

  it("is null for a session that isn't Razorpay's", () => {
    expect(toHandoff({}, prefill)).toBeNull()
    expect(toHandoff(undefined, prefill)).toBeNull()
    expect(toHandoff({ ...data, amount: "84900" }, prefill)).toBeNull()
  })
})

describe("askedClaim", () => {
  const claim = { razorpay_payment_id: "pay_Test1", razorpay_signature: "a1".repeat(32) }

  it("takes the payment's id and the signature, and drops the rest", () => {
    const sent = { ...claim, razorpay_order_id: "order_2", amount: 1 }
    expect(askedClaim(sent)).toEqual(claim)
  })

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a text", "pay_Test1"],
    ["a claim with no signature", { razorpay_payment_id: "pay_Test1" }],
    ["an id that is an object", { ...claim, razorpay_payment_id: { $ne: null } }],
    ["an id with a path in it", { ...claim, razorpay_payment_id: "pay_1/../orders" }],
    ["a signature that is too long", { ...claim, razorpay_signature: "a".repeat(65) }],
  ])("refuses %s", (_, sent) => {
    expect(askedClaim(sent)).toBeNull()
  })
})
