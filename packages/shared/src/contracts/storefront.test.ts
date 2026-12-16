import { describe, expect, it } from "vitest"

import { StorefrontResponse } from "./storefront"

// The seam is the contract: the storefront's parse of the wire body the
// backend's mapper writes.

describe("StorefrontResponse", () => {
  it("accepts the store's name and its switches, with or without a date", () => {
    for (const paused_until of ["2026-10-12", null]) {
      const body = { store: { name: "ArtisanKatha", ordering_paused: true, paused_until } }
      expect(StorefrontResponse.parse(body)).toEqual(body)
    }
  })

  it("rejects a body without the store's name or switches, or with a date that is not one", () => {
    expect(StorefrontResponse.safeParse({ store: {} }).success).toBe(false)
    expect(StorefrontResponse.safeParse({ store: { name: "ArtisanKatha" } }).success).toBe(false)
    expect(
      StorefrontResponse.safeParse({
        store: { name: "ArtisanKatha", ordering_paused: true, paused_until: "12 October" },
      }).success
    ).toBe(false)
  })
})
