import { describe, expect, it } from "vitest"

import {
  ADDRESS_FIELD_ERRORS,
  ADDRESS_LENGTH_ERRORS,
  AddressInput,
  addressLines,
  indianMobileDigits,
} from "./address"

// The address and phone contract (04 C.9, binding fact 4; ADR-14): the one
// schema the checkout's saveContactAndAddress action parses before it writes
// the cart's address, so no path stores a free-text state, a phone that is
// not an Indian mobile number or a PIN off the rule.

const asha = {
  first_name: " Asha ",
  last_name: "Sen",
  phone: "98765 43210",
  email: " Asha@Example.com ",
  address_1: "12 Lake Road",
  address_2: "Southern Avenue",
  landmark: "",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
}

describe("AddressInput", () => {
  it("normalises a complete address: trimmed names, the phone in E.164, the email lower case, no landmark", () => {
    expect(AddressInput.parse(asha)).toEqual({
      first_name: "Asha",
      last_name: "Sen",
      phone: "+919876543210",
      email: "asha@example.com",
      address_1: "12 Lake Road",
      address_2: "Southern Avenue",
      landmark: null,
      city: "Kolkata",
      province: "in-wb",
      postal_code: "700029",
    })
  })

  it("keeps a landmark when one is given", () => {
    expect(AddressInput.parse({ ...asha, landmark: " Opposite the lake " }).landmark).toBe(
      "Opposite the lake"
    )
  })

  it.each([
    ["first_name", ""],
    ["last_name", "   "],
    ["phone", "12345"],
    ["phone", "+91 5555 555555"],
    ["email", "asha@"],
    ["address_1", ""],
    ["address_2", ""],
    ["city", ""],
    ["province", "West Bengal"],
    ["province", "in-xx"],
    ["postal_code", "070029"],
    ["postal_code", "7000291"],
  ])("refuses %s = %j with that field's own sentence", (field, value) => {
    const refused = AddressInput.safeParse({ ...asha, [field]: value })
    expect(refused.success).toBe(false)
    const issue = refused.error?.issues.find((candidate) => candidate.path[0] === field)
    expect(issue?.message).toBe(ADDRESS_FIELD_ERRORS[field as keyof typeof ADDRESS_FIELD_ERRORS])
  })

  it.each([
    ["first_name", 61],
    ["last_name", 61],
    ["address_1", 81],
    ["address_2", 81],
    ["landmark", 81],
    ["city", 31],
  ])(
    "refuses a %s of %i characters with the cap's own sentence, never a length to an empty field",
    (field, length) => {
      const refused = AddressInput.safeParse({ ...asha, [field]: "x".repeat(length) })
      expect(refused.success).toBe(false)
      const issue = refused.error?.issues.find((candidate) => candidate.path[0] === field)
      expect(issue?.message).toBe(
        ADDRESS_LENGTH_ERRORS[field as keyof typeof ADDRESS_LENGTH_ERRORS]
      )
      expect(AddressInput.safeParse({ ...asha, [field]: "x".repeat(length - 1) }).success).toBe(
        true
      )
    }
  )

  it("names every field's error in the interface's voice, with no apology", () => {
    for (const message of [
      ...Object.values(ADDRESS_FIELD_ERRORS),
      ...Object.values(ADDRESS_LENGTH_ERRORS),
    ]) {
      expect(message).toMatch(/^[A-Z].*\.$/)
      expect(message).not.toMatch(/sorry|invalid|error/i)
    }
  })
})

describe("indianMobileDigits", () => {
  it("gives the ten digits of a stored number for the field whose +91 is its own, and leaves anything else alone", () => {
    expect(indianMobileDigits("+919876543210")).toBe("9876543210")
    expect(indianMobileDigits("9876543210")).toBe("9876543210")
    expect(indianMobileDigits("")).toBe("")
  })
})

describe("addressLines", () => {
  it("writes the address as the parcel label reads it: name, lines, landmark, city with state and PIN, phone", () => {
    expect(
      addressLines({
        first_name: "Asha",
        last_name: "Sen",
        address_1: "12 Lake Road",
        address_2: "Southern Avenue",
        landmark: "Opposite the lake",
        city: "Kolkata",
        province: "in-wb",
        postal_code: "700029",
        phone: "+919876543210",
      })
    ).toEqual([
      "Asha Sen",
      "12 Lake Road",
      "Southern Avenue",
      "Opposite the lake",
      "Kolkata, West Bengal 700029",
      "+91 98765 43210",
    ])
  })

  it("leaves out a missing landmark and an unknown state's name falls back to the code", () => {
    expect(
      addressLines({
        first_name: "Asha",
        last_name: "Sen",
        address_1: "12 Lake Road",
        address_2: "Southern Avenue",
        landmark: null,
        city: "Kolkata",
        province: "in-zz",
        postal_code: "700029",
        phone: "+919876543210",
      })
    ).toEqual([
      "Asha Sen",
      "12 Lake Road",
      "Southern Avenue",
      "Kolkata, in-zz 700029",
      "+91 98765 43210",
    ])
  })
})
