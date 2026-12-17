import { describe, expect, it } from "vitest"

import { askedClaim, toHandoff } from "./razorpay"

const prefill = { name: "Asha Rao", email: "asha@example.com", contact: "+919876543210" }

describe("toHandoff", () => {
  it("hands the window the attempt's key id, Razorpay's order and the amount, with the shopper's details", () => {
    const options = {
      key_id: "rzp_test_1",
      order_id: "order_1",
      amount: 84900,
      currency: "INR",
    } as const
    expect(toHandoff(options as never, prefill)).toEqual({
      key: "rzp_test_1",
      order_id: "order_1",
      amount: 84900,
      currency: "INR",
      prefill,
    })
  })
})

describe("askedClaim", () => {
  const claim = {
    razorpay_order_id: "order_Test1",
    razorpay_payment_id: "pay_Test1",
    razorpay_signature: "a1".repeat(32),
  }

  it("takes Razorpay's order and payment ids and the signature, and drops the rest", () => {
    const sent = { ...claim, amount: 1, attempt: "pa_1" }
    expect(askedClaim(sent)).toEqual(claim)
  })

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a text", "pay_Test1"],
    ["a claim with no signature", { ...claim, razorpay_signature: undefined }],
    ["a claim with no order", { ...claim, razorpay_order_id: undefined }],
    ["an id that is an object", { ...claim, razorpay_payment_id: { $ne: null } }],
    ["an id with a path in it", { ...claim, razorpay_payment_id: "pay_1/../orders" }],
    ["an order id with a path in it", { ...claim, razorpay_order_id: "order_1/../payments" }],
    ["a signature that is too long", { ...claim, razorpay_signature: "a".repeat(65) }],
  ])("refuses %s", (_, sent) => {
    expect(askedClaim(sent)).toBeNull()
  })
})
