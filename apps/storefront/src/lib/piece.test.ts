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
      photo: null,
    })
  })

  it("gives the address of the first photograph", () => {
    const product = {
      handle: "dokra-sarathi-figurine",
      title: "Dokra Sarathi Figurine",
      images: [{ url: "http://localhost:9000/static/sarathi-1.webp" }, { url: "sarathi-2.webp" }],
      variants: [{ calculated_price: { calculated_amount: 5200 } }],
    }

    expect(toPiece(product)?.photo).toBe("http://localhost:9000/static/sarathi-1.webp")
  })

  it("gives null for a product that has no price in the region", () => {
    const product = { handle: "unpriced-bowl", title: "Unpriced bowl", variants: [{}] }

    expect(toPiece(product)).toBeNull()
  })
})
