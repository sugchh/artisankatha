import { describe, expect, it } from "vitest"
import { availableOf, isHandle, stockLine, toPiece, toPieceDetail, toStallPiece } from "./piece"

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

  it("gives the photograph the operator put first in Admin, whatever order the answer has", () => {
    const product = {
      handle: "dokra-sarathi-figurine",
      title: "Dokra Sarathi Figurine",
      images: [
        { url: "sarathi-back.webp", rank: 2 },
        { url: "sarathi-front.webp", rank: 0 },
        { url: "sarathi-side.webp", rank: 1 },
      ],
      variants: [{ calculated_price: { calculated_amount: 5200 } }],
    }

    expect(toPiece(product)?.photo).toBe("sarathi-front.webp")
  })

  it("gives null for a product that has no price in the region", () => {
    const product = { handle: "unpriced-bowl", title: "Unpriced bowl", variants: [{}] }

    expect(toPiece(product)).toBeNull()
  })
})

describe("toStallPiece", () => {
  const product = {
    handle: "blue-chevron-diary",
    title: "Blue & Coral Chevron Diary",
    variants: [{ calculated_price: { calculated_amount: 450 } }],
  }

  it("names the item type by Medusa's product type: a key for the address, and its name", () => {
    expect(toStallPiece({ ...product, type: { value: "Spectacle case" } })?.type).toEqual({
      key: "spectacle-case",
      label: "Spectacle case",
    })
  })

  it("gives no item type to a piece without one, or with a name no address could ask for", () => {
    expect(toStallPiece(product)?.type).toBeNull()
    expect(toStallPiece({ ...product, type: null })?.type).toBeNull()
    expect(toStallPiece({ ...product, type: { value: "साड़ी" } })?.type).toBeNull()
  })
})

describe("isHandle", () => {
  it("accepts lower-case words and digits joined by single hyphens", () => {
    expect(isHandle("dhokra-horse")).toBe(true)
    expect(isHandle("saree-2")).toBe(true)
  })

  it.each(["", "Dhokra-Horse", "dhokra horse", "dhokra--horse", "-horse", "../admin", "a?b=1"])(
    "refuses %j",
    (text) => {
      expect(isHandle(text)).toBe(false)
    }
  )
})

describe("toPieceDetail", () => {
  it("adds the description, and gives null for an empty one", () => {
    const product = {
      handle: "dhokra-horse",
      title: "Dhokra horse",
      description: "A brass horse, cast by hand.",
      variants: [{ id: "variant_01", calculated_price: { calculated_amount: 1499 } }],
    }

    expect(toPieceDetail(product)?.description).toBe("A brass horse, cast by hand.")
    expect(toPieceDetail({ ...product, description: "" })?.description).toBeNull()
  })

  it("carries the id of the variant that goes into a bag", () => {
    const product = {
      handle: "dhokra-horse",
      title: "Dhokra horse",
      variants: [{ id: "variant_01", calculated_price: { calculated_amount: 1499 } }],
    }

    expect(toPieceDetail(product)?.variantId).toBe("variant_01")
  })

  it("gives every photograph, in the order the operator gave them in Admin", () => {
    const product = {
      handle: "dokra-sarathi-figurine",
      title: "Dokra Sarathi Figurine",
      images: [
        { url: "sarathi-back.webp", rank: 2 },
        { url: "sarathi-front.webp", rank: 0 },
        { url: "sarathi-side.webp", rank: 1 },
      ],
      variants: [{ id: "variant_01", calculated_price: { calculated_amount: 5200 } }],
    }

    expect(toPieceDetail(product)?.photos).toEqual([
      "sarathi-front.webp",
      "sarathi-side.webp",
      "sarathi-back.webp",
    ])
    expect(toPieceDetail({ ...product, images: null })?.photos).toEqual([])
  })

  it("carries the handles of the piece's categories, for its trail", () => {
    const product = {
      handle: "dokra-sarathi-figurine",
      title: "Dokra Sarathi Figurine",
      categories: [{ handle: "art" }, { handle: "staff-picks" }],
      variants: [{ id: "variant_01", calculated_price: { calculated_amount: 5200 } }],
    }

    expect(toPieceDetail(product)?.categories).toEqual(["art", "staff-picks"])
    expect(toPieceDetail({ ...product, categories: null })?.categories).toEqual([])
  })
})

describe("availableOf", () => {
  const counted = { manage_inventory: true, allow_backorder: false }

  it("gives what Medusa counts at the stall's locations, for a variant it counts", () => {
    expect(availableOf({ ...counted, inventory_quantity: 3 })).toBe(3)
  })

  it("gives none for a variant without a stock level, or with every piece held by orders", () => {
    expect(availableOf({ ...counted, inventory_quantity: 0 })).toBe(0)
    expect(availableOf({ ...counted, inventory_quantity: -2 })).toBe(0)
  })

  it("gives no count where the answer leaves the count out, so no piece reads as sold out by mistake", () => {
    expect(availableOf({ ...counted, inventory_quantity: null })).toBeNull()
    expect(availableOf({ ...counted })).toBeNull()
  })

  it("caps nothing for a variant Medusa doesn't count, or sells past its stock", () => {
    expect(
      availableOf({ manage_inventory: false, allow_backorder: false, inventory_quantity: null })
    ).toBeNull()
    expect(availableOf({ ...counted, allow_backorder: true, inventory_quantity: 0 })).toBeNull()
  })
})

// The old store's availabilityLines cases for a small batch, in its words, with what the stall can
// sell for the live state: every piece reads as a small batch until slice 28 (ADR 0077).
describe("stockLine", () => {
  it("counts a small batch in digits beside the last-few dot while five or fewer are left, and says in stock past the ceiling", () => {
    expect(stockLine(1)).toEqual({ mark: "last-few", lead: "1 left in this batch" })
    expect(stockLine(3)).toEqual({ mark: "last-few", lead: "3 left in this batch" })
    expect(stockLine(5)?.lead).toBe("5 left in this batch")
    expect(stockLine(6)).toEqual({ mark: "dot", lead: "In stock" })
  })

  it("says sold out beside a ring when the stall has none", () => {
    expect(stockLine(0)).toEqual({ mark: "ring", lead: "Sold out" })
  })

  it("writes no line where nothing caps the variant, or its count couldn't be read", () => {
    expect(stockLine(null)).toBeNull()
  })
})
