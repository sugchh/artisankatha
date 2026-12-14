import { describe, expect, it } from "vitest"

import { badgeFor, type BadgeInput } from "./badges"

// The old store's badges.test.ts, whole. The one badge a card may carry (DESIGN.md, "Badges"): at
// most one, by a fixed priority, every word from the store's own data.

const today = "2026-09-28"

const piece = (over: Partial<BadgeInput> = {}): BadgeInput => ({
  availability: "in_stock",
  available_quantity: 3,
  stock_nature: "small_batch",
  is_assorted: false,
  arrived_on: null,
  ...over,
})

describe("badgeFor", () => {
  it("shows nothing for a small batch with no recent arrival", () => {
    expect(badgeFor(piece(), today)).toBeNull()
  })

  it("shows Sold out or Temporarily reserved first, over every other badge", () => {
    expect(
      badgeFor(piece({ availability: "sold_out", available_quantity: 0, is_assorted: true }), today)
    ).toEqual({ kind: "sold_out", label: "Sold out" })
    expect(
      badgeFor(
        piece({
          availability: "temporarily_reserved",
          available_quantity: 0,
          stock_nature: "one_of_a_kind",
        }),
        today
      )
    ).toEqual({ kind: "temporarily_reserved", label: "Temporarily reserved" })
  })

  it("shows One of a kind only for an unassorted single piece with one available", () => {
    expect(
      badgeFor(piece({ stock_nature: "one_of_a_kind", available_quantity: 1 }), today)
    ).toEqual({ kind: "one_of_a_kind", label: "One of a kind" })
    // Uniqueness is never inferred from a count of one alone.
    expect(
      badgeFor(piece({ stock_nature: "small_batch", available_quantity: 1 }), today)
    ).toBeNull()
    expect(
      badgeFor(piece({ stock_nature: "one_of_a_kind", available_quantity: 2 }), today)
    ).toBeNull()
  })

  it("shows Assorted design ahead of Made to order and an arrival", () => {
    expect(
      badgeFor(
        piece({ is_assorted: true, stock_nature: "made_to_order", arrived_on: "2026-09-25" }),
        today
      )
    ).toEqual({ kind: "assorted", label: "Assorted design" })
  })

  it("shows Made to order ahead of a recent arrival", () => {
    expect(
      badgeFor(
        piece({ stock_nature: "made_to_order", availability: "made_to_order", arrived_on: today }),
        today
      )
    ).toEqual({ kind: "made_to_order", label: "Made to order" })
  })

  it("shows an arrival batch under the window by its short date, and none at or past it", () => {
    // The short date is the badge's alone: every other day the store writes is written out.
    expect(badgeFor(piece({ arrived_on: "2026-09-25" }), today)).toEqual({
      kind: "arrived",
      label: "Arrived 25 Sept",
    })
    expect(badgeFor(piece({ arrived_on: "2026-09-08" }), today)).toEqual({
      kind: "arrived",
      label: "Arrived 8 Sept",
    })
    expect(badgeFor(piece({ arrived_on: "2026-09-07" }), today)).toBeNull()
  })
})
