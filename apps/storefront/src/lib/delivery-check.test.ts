import type { PincodeDTO } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { deliveryMessage } from "./delivery-check"

// The old store's delivery.test.ts whole, beside the words it tests: the delivery check's answer for
// each answer the PIN code route can give. The store's own delivery.test.ts is the delivery fee's.

const served: PincodeDTO = {
  state_code: "in-wb",
  state_name: "West Bengal",
  district_suggestion: "Kolkata",
  serviceable: true,
  cod_available: true,
  cod_reason: null,
  promise: { dispatch_by: "2026-09-30", window_start: "2026-10-01", window_end: "2026-10-02" },
}

describe("deliveryMessage", () => {
  it("writes the dated window in words with cash on delivery, for a piece that offers it", () => {
    expect(deliveryMessage("700029", served, true)).toEqual({
      tone: "success",
      text: "Reaches 700029 by Friday 2\u{a0}October. Cash on delivery is available there.",
    })
  })

  it("warns that a PIN the courier serves without cash on delivery still gets the piece, by its date", () => {
    expect(deliveryMessage("781001", { ...served, cod_available: false }, true)).toEqual({
      tone: "warning",
      text: "Reaches 781001 by Friday 2\u{a0}October, but cash on delivery isn't available there.",
    })
  })

  it("says nothing about cash on delivery for a piece that never offers it", () => {
    expect(deliveryMessage("700029", served, false)).toEqual({
      tone: "success",
      text: "Reaches 700029 by Friday 2\u{a0}October.",
    })
  })

  it("turns a PIN nobody serves into the plain refusal", () => {
    expect(
      deliveryMessage(
        "794001",
        { ...served, serviceable: false, cod_available: false, promise: null },
        true
      )
    ).toEqual({ tone: "danger", text: "We can't deliver to 794001 yet. Try another PIN code." })
  })

  it("promises no date while the courier cannot be reached, and nothing about cash on delivery", () => {
    expect(
      deliveryMessage("700029", { ...served, cod_available: false, promise: null }, true)
    ).toEqual({
      tone: "info",
      text: "We deliver to 700029. We'll email you the delivery date once your order is packed.",
    })
  })
})
