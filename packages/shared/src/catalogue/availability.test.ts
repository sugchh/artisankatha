import { describe, expect, it } from "vitest"

import { AVAILABILITY_STATES, availabilityStateOf, sellableCount } from "./availability"

describe("availabilityStateOf", () => {
  it("names the four states of 04 C.7", () => {
    expect([...AVAILABILITY_STATES]).toEqual([
      "in_stock",
      "made_to_order",
      "temporarily_reserved",
      "sold_out",
    ])
  })

  it("is in stock or made to order while anything is available", () => {
    expect(availabilityStateOf({ available: 1, stock_nature: "one_of_a_kind" })).toBe("in_stock")
    expect(availabilityStateOf({ available: 3, stock_nature: "small_batch" })).toBe("in_stock")
    expect(availabilityStateOf({ available: 2, stock_nature: "made_to_order" })).toBe(
      "made_to_order"
    )
    expect(availabilityStateOf({ available: 1, stock_nature: null })).toBe("in_stock")
  })

  it("is sold out at nothing available and no hold that could release it", () => {
    expect(availabilityStateOf({ available: 0, stock_nature: "one_of_a_kind" })).toBe("sold_out")
    expect(availabilityStateOf({ available: -1, stock_nature: "small_batch" })).toBe("sold_out")
    expect(availabilityStateOf({ available: 0, stock_nature: "made_to_order" })).toBe("sold_out")
    expect(
      availabilityStateOf({ available: 0, stock_nature: "one_of_a_kind", held_by_others: 0 })
    ).toBe("sold_out")
  })

  it("is temporarily reserved when other shoppers' holds cover the shortfall, and sold out when stock itself is gone", () => {
    expect(
      availabilityStateOf({ available: 0, stock_nature: "one_of_a_kind", held_by_others: 1 })
    ).toBe("temporarily_reserved")
    expect(
      availabilityStateOf({ available: 0, stock_nature: "small_batch", held_by_others: 3 })
    ).toBe("temporarily_reserved")
    // Three in stock, one sold: nothing left even without the holds.
    expect(
      availabilityStateOf({ available: -1, stock_nature: "small_batch", held_by_others: 1 })
    ).toBe("sold_out")
    // The holder's own view counts no hold against them.
    expect(
      availabilityStateOf({ available: 1, stock_nature: "one_of_a_kind", held_by_others: 0 })
    ).toBe("in_stock")
  })
})

// The store's own cases: a piece whose stock Medusa doesn't count, and the one rule both apps read
// a variant's stock by (ADR 0110).
describe("a stock Medusa doesn't count", () => {
  it("is in stock, or made to order, and never sold out", () => {
    expect(availabilityStateOf({ available: null, stock_nature: "small_batch" })).toBe("in_stock")
    expect(availabilityStateOf({ available: null, stock_nature: "made_to_order" })).toBe(
      "made_to_order"
    )
  })
})

describe("sellableCount", () => {
  const managed = { manage_inventory: true, allow_backorder: false }

  it("counts a managed variant's stock, and never below nought", () => {
    expect(sellableCount(managed, 3)).toBe(3)
    expect(sellableCount(managed, 0)).toBe(0)
    expect(sellableCount(managed, -2)).toBe(0)
  })

  it("has no count for a variant whose stock isn't managed, one that takes backorders, or a count the read lost", () => {
    expect(sellableCount({ manage_inventory: false, allow_backorder: false }, 3)).toBeNull()
    expect(sellableCount({ allow_backorder: false }, 3)).toBeNull()
    expect(sellableCount({ manage_inventory: true, allow_backorder: true }, 3)).toBeNull()
    expect(sellableCount(managed, null)).toBeNull()
    expect(sellableCount(managed, undefined)).toBeNull()
  })
})
