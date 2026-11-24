import { describe, expect, it } from "vitest"

import { savedAddress } from "./checkout"

const kept = {
  first_name: "Asha",
  last_name: "Rao",
  phone: "+919876543210",
  address_1: "Flat 4B, Rosewood Apartments",
  address_2: "12 Lake Road",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700019",
}

describe("savedAddress", () => {
  it("shows a cart's address to the customer whose cart it is, the phone as ten digits", () => {
    const cart = { customer_id: "cus_asha", shipping_address: kept }

    expect(savedAddress(cart, "cus_asha")).toEqual({ ...kept, phone: "9876543210" })
  })

  it("shows nothing of a cart that is another customer's", () => {
    const cart = { customer_id: "cus_asha", shipping_address: kept }

    expect(savedAddress(cart, "cus_bela")).toBeNull()
  })

  it("shows nothing of a cart that is nobody's yet", () => {
    expect(savedAddress({ customer_id: null, shipping_address: kept }, "cus_bela")).toBeNull()
  })

  it("takes a new cart's address, which names only the country, as no address", () => {
    const cart = { customer_id: "cus_asha", shipping_address: { address_1: null } }

    expect(savedAddress(cart, "cus_asha")).toBeNull()
  })
})
