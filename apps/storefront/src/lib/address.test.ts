import { describe, expect, it } from "vitest"

import { askedAddress } from "./address"

/** A form as a browser posts it: every field is text. */
function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const asha = {
  first_name: "Asha",
  last_name: "Rao",
  phone: "98765 43210",
  address_1: "Flat 4B, Rosewood Apartments",
  address_2: "12 Lake Road",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700019",
}

describe("askedAddress", () => {
  it("answers an address in India, with the mobile number as +91 and ten digits", () => {
    const stored = { ...asha, phone: "+919876543210", country_code: "in" }

    expect(askedAddress(form(asha))).toEqual(stored)
  })

  it.each(["9876543210", "+91 98765-43210", "09876543210"])("stores %j as one number", (phone) => {
    expect(askedAddress(form({ ...asha, phone }))?.phone).toBe("+919876543210")
  })

  it.each([
    ["a PIN of five digits", { postal_code: "70001" }],
    ["a state typed as its name", { province: "West Bengal" }],
    ["a landline number", { phone: "033 2345 6789" }],
    ["a street of spaces", { address_2: "   " }],
    ["a city of 31 letters", { city: "x".repeat(31) }],
  ])("answers null for %s", (_name, change) => {
    expect(askedAddress(form({ ...asha, ...change }))).toBeNull()
  })
})
