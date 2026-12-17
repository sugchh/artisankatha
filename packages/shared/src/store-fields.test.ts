import { describe, expect, it } from "vitest"

import { STORE_FIELDS } from "./store-fields"

describe("STORE_FIELDS", () => {
  it.each(Object.keys(STORE_FIELDS) as (keyof typeof STORE_FIELDS)[])(
    "lists the %s paths each once, spelled out in full",
    (resource) => {
      const paths = STORE_FIELDS[resource]

      expect(paths.length).toBeGreaterThan(0)
      expect(new Set(paths).size).toBe(paths.length)
      for (const path of paths) {
        // A relation grants nothing nested under it and a star selects a relation whole, so every
        // path is a plain dotted field name.
        expect(path).toMatch(/^[a-z0-9_]+(\.[a-z0-9_]+)*$/)
      }
    }
  )

  it("lists the cart paths the bag and checkout read", () => {
    const paths = STORE_FIELDS.carts

    expect(paths).toContain("id")
    expect(paths).toContain("total")
    expect(paths).toContain("items.quantity")
    expect(paths).toContain("shipping_address.postal_code")
    // The checkout keeps the landmark in the address's metadata, finds whose bag it is, and opens
    // the payment session.
    expect(paths).toContain("shipping_address.metadata")
    expect(paths).toContain("customer.id")
    expect(paths).toContain("payment_collection.payment_sessions.data")
  })

  it("lists the category paths a listing's heading and intro read", () => {
    expect(STORE_FIELDS.product_categories).toEqual(["name", "handle", "description"])
  })

  it("lists the region path the bag reads to find the store's one region", () => {
    expect(STORE_FIELDS.regions).toEqual(["id"])
  })

  it("lists the account's contact and its addresses, with the landmark and the default", () => {
    const paths = STORE_FIELDS.customers

    expect(paths).toContain("email")
    expect(paths).toContain("phone")
    expect(paths).toContain("addresses.postal_code")
    expect(paths).toContain("addresses.metadata")
    expect(paths).toContain("addresses.is_default_shipping")
  })
})
