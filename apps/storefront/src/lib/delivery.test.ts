import { paise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { formatFee, orderTotal, toDelivery } from "./delivery"

describe("toDelivery", () => {
  it("keeps the id and the name, and the fee in paise", () => {
    expect(toDelivery([{ id: "so_1", name: "Standard delivery", amount: 99 }])).toEqual({
      id: "so_1",
      name: "Standard delivery",
      fee: 9900,
    })
  })

  it("answers null when Medusa offers no way to deliver", () => {
    expect(toDelivery([])).toBeNull()
  })

  it("refuses an option without an amount, so that a delivery is never free by accident", () => {
    const option = { id: "so_1", name: "Standard delivery", amount: Number.NaN }

    expect(() => toDelivery([option])).toThrow(TypeError)
  })
})

describe("formatFee", () => {
  it.each([
    [9900, "₹99"],
    [0, "Free"],
  ])("shows %i paise as %s", (fee, text) => {
    expect(formatFee(paise(fee))).toBe(text)
  })
})

describe("orderTotal", () => {
  it("adds the fee to the pieces", () => {
    expect(orderTotal(paise(75000), paise(9900))).toBe(84900)
  })
})
