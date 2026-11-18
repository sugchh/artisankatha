import { describe, expect, it } from "vitest"

import { toPiece } from "./piece"

describe("toPiece", () => {
  it("keeps the handle and the title, and turns Medusa's rupees into paise", () => {
    const product = {
      handle: "dhokra-horse",
      title: "Dhokra horse",
      variants: [{ calculated_price: { calculated_amount: 1499 } }],
    }

    expect(toPiece(product)).toEqual({
      handle: "dhokra-horse",
      title: "Dhokra horse",
      price: 149900,
    })
  })

  it("gives null for a product that has no price in the region", () => {
    const product = { handle: "unpriced-bowl", title: "Unpriced bowl", variants: [{}] }

    expect(toPiece(product)).toBeNull()
  })
})
