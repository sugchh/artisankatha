import { describe, expect, it } from "vitest"

import { product, productImage, variant } from "@/lib/catalogue.fixtures"

import { availableOf, isHandle, isMadeToOrder, stockLine, toPieceDetail } from "./piece"

describe("isHandle", () => {
  it("accepts lower-case words and digits joined by single hyphens", () => {
    expect(isHandle("dhokra-horse")).toBe(true)
    expect(isHandle("saree-2")).toBe(true)
  })

  it("accepts a handle of 100 characters and refuses a longer one, which no piece can have", () => {
    expect(isHandle("a".repeat(100))).toBe(true)
    expect(isHandle("a".repeat(101))).toBe(false)
  })

  it.each(["", "Dhokra-Horse", "dhokra horse", "dhokra--horse", "-horse", "../admin", "a?b=1"])(
    "refuses %j",
    (text) => {
      expect(isHandle(text)).toBe(false)
    }
  )
})

describe("toPieceDetail", () => {
  const two = product({
    product: {
      images: [
        productImage(),
        productImage({ id: "img_2", url: "https://media.localhost/kantha-stole-2.webp" }),
      ],
    },
    variants: [
      variant({ id: "variant_1", options: [{ title: "Blouse piece", value: "Included" }] }),
      variant({ id: "variant_2", options: [{ title: "Blouse piece", value: "Not included" }] }),
    ],
    facts: { stock_nature: "made_to_order", cod_eligible: false, returnable: false },
  })

  it("names the piece, with its first photograph and that photograph's own alt text", () => {
    expect(toPieceDetail(two)).toMatchObject({
      handle: "kantha-stole",
      title: "Kantha stole in indigo",
      photo: {
        url: "https://media.localhost/kantha-stole-1.webp",
        alt: "The stole laid flat, rows of red running stitch across undyed tussar",
      },
    })
  })

  it("names the piece's craft and district, then what the buyer receives, as a bag line says it", () => {
    expect(toPieceDetail(two)).toMatchObject({
      craftLine: "Kantha, Birbhum",
      about: "Kantha, Birbhum. One stole.",
    })
    const assorted = product({
      facts: {
        whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: ["blouse piece"] },
        is_assorted: true,
        assorted_note: "One saree, design chosen by us",
      },
    })
    expect(toPieceDetail(assorted).about).toBe(
      "Kantha, Birbhum. One saree. Blouse piece not included. One saree, design chosen by us."
    )
    const unsaid = product({ facts: { whats_included: { items: [], excludes: [] } } })
    expect(toPieceDetail(unsaid).about).toBe("Kantha, Birbhum.")
  })

  it("carries the variants a bag may hold with the options that name them, and the facts the bag reads", () => {
    expect(toPieceDetail(two).variants).toEqual([
      { id: "variant_1", options: [{ title: "Blouse piece", value: "Included" }] },
      { id: "variant_2", options: [{ title: "Blouse piece", value: "Not included" }] },
    ])
    expect(toPieceDetail(two).facts).toMatchObject({
      stock_nature: "made_to_order",
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      cod_eligible: false,
      returnable: false,
    })
  })

  it("adds the description, gives null for an empty one, and no photograph for a piece without", () => {
    expect(toPieceDetail(product()).description).toBe(
      "An indigo stole quilted with rows of running stitch. The border carries a line of birds."
    )
    const bare = product({ product: { description: "", images: [] } })
    expect(toPieceDetail(bare)).toMatchObject({ description: null, photo: null })
  })
})

describe("isMadeToOrder", () => {
  it("is true of a made-to-order piece alone", () => {
    expect(isMadeToOrder("made_to_order")).toBe(true)
    expect(isMadeToOrder("small_batch")).toBe(false)
    expect(isMadeToOrder("one_of_a_kind")).toBe(false)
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
// sell for the live state (ADR 0077). A piece's own stock nature comes with the product route
// (ADR 0114): lib/product.test.ts has the other natures' cases.
describe("stockLine", () => {
  it("counts a small batch in digits beside the last-few dot while five or fewer are left, and says in stock past the ceiling", () => {
    expect(stockLine(1, "small_batch")).toEqual({
      mark: "last-few",
      lead: "1 left in this batch",
      rest: null,
    })
    expect(stockLine(3, "small_batch")).toEqual({
      mark: "last-few",
      lead: "3 left in this batch",
      rest: null,
    })
    expect(stockLine(5, "small_batch")?.lead).toBe("5 left in this batch")
    expect(stockLine(6, "small_batch")).toEqual({ mark: "dot", lead: "In stock", rest: null })
  })

  it("says sold out beside a ring when the stall has none", () => {
    expect(stockLine(0, "small_batch")).toEqual({ mark: "ring", lead: "Sold out", rest: null })
  })

  it("writes no line where nothing caps the variant, or its count couldn't be read", () => {
    expect(stockLine(null, "small_batch")).toBeNull()
    expect(stockLine(null, "one_of_a_kind")).toBeNull()
  })
})
