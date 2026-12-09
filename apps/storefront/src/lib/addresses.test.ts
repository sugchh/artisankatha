import { AddressInput } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import {
  addressBody,
  // @ts-expect-error slice 56: the account's Addresses page names no address to delete yet
  deleteLabel,
  sameAddress,
  savedAddresses,
  type SavedAddress,
} from "./addresses"

// The account's saved addresses (04 E.4.9, C.9; ADR-226): Medusa's customer
// addresses as the Addresses page and the checkout show them, the default
// first, the landmark read from the address's versioned metadata and the
// phone as the field's ten digits; the Delete label that names the address;
// whether two addresses are the same place; and the one body every address
// write sends, the cart's and the account's alike.

const medusa = (over: Record<string, unknown> = {}) => ({
  id: "caddr_1",
  first_name: "Priya",
  last_name: "Sen",
  address_1: "Flat 4B, Rosewood Apartments",
  address_2: "12 Lake Road, Ballygunge",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
  phone: "+919830012345",
  metadata: { v: 1, landmark: "Near Lake Kalibari" },
  is_default_shipping: false,
  ...over,
})

const priya: SavedAddress = {
  id: "caddr_1",
  isDefault: false,
  fields: {
    first_name: "Priya",
    last_name: "Sen",
    phone: "9830012345",
    address_1: "Flat 4B, Rosewood Apartments",
    address_2: "12 Lake Road, Ballygunge",
    landmark: "Near Lake Kalibari",
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
  },
}

describe("savedAddresses", () => {
  it("reads each address as the form's fields, the landmark from its metadata", () => {
    expect(savedAddresses([medusa()])).toEqual([priya])
  })

  it("puts the default first and keeps the rest in the order Medusa answered", () => {
    const answered = [
      medusa({ id: "caddr_1" }),
      medusa({ id: "caddr_2" }),
      medusa({ id: "caddr_3", is_default_shipping: true }),
    ]
    expect(savedAddresses(answered).map(({ id, isDefault }) => [id, isDefault])).toEqual([
      ["caddr_3", true],
      ["caddr_1", false],
      ["caddr_2", false],
    ])
  })

  it("reads a missing value as an empty field and malformed metadata as no landmark", () => {
    const [address] = savedAddresses([
      medusa({ address_2: null, phone: null, metadata: { landmark: 4 } }),
    ])
    expect(address?.fields).toMatchObject({ address_2: "", phone: "", landmark: "" })
  })
})

describe.skip("slice 56: deleteLabel, for the Addresses page", () => {
  it("names the address by its first line and its city", () => {
    expect(deleteLabel(priya)).toBe("Delete the address at Flat 4B, Rosewood Apartments, Kolkata")
  })
})

describe("sameAddress", () => {
  it("is the same place whatever the phone, and another place when any line differs", () => {
    expect(sameAddress(priya.fields, { ...priya.fields, phone: "9876543210" })).toBe(true)
    expect(sameAddress(priya.fields, { ...priya.fields, landmark: "" })).toBe(false)
    expect(sameAddress(priya.fields, { ...priya.fields, postal_code: "700019" })).toBe(false)
  })
})

describe("addressBody", () => {
  it("writes the parsed address whole, in India, with the landmark in the versioned metadata", () => {
    const parsed = AddressInput.parse({ ...priya.fields, email: "priya@example.com" })
    expect(addressBody(parsed)).toEqual({
      first_name: "Priya",
      last_name: "Sen",
      phone: "+919830012345",
      address_1: "Flat 4B, Rosewood Apartments",
      address_2: "12 Lake Road, Ballygunge",
      city: "Kolkata",
      province: "in-wb",
      postal_code: "700029",
      country_code: "in",
      metadata: { v: 1, landmark: "Near Lake Kalibari" },
    })
  })
})
