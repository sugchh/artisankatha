import { describe, expect, it } from "vitest"

import {
  ADDRESS_BODY_ERRORS,
  ADDRESS_FIELD_ERRORS,
  ADDRESS_LENGTH_ERRORS,
  AccountAddressBody,
  AddressBody,
  AddressInput,
  HIDDEN_CHARACTER_ERROR,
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

  it.each(["first_name", "last_name", "address_1", "address_2", "landmark", "city"])(
    "refuses a hidden character inside %s, such as a tab or a NUL, with a sentence of its own",
    (field) => {
      for (const value of ["Lake\tRoad", "Lake\u0000Road", "Lake\uD800Road"]) {
        const refused = AddressInput.safeParse({ ...asha, [field]: value })
        const issue = refused.error?.issues.find((candidate) => candidate.path[0] === field)
        expect(issue?.message).toBe(HIDDEN_CHARACTER_ERROR)
      }
    }
  )

  // The store's own (ADR 0099): a soft hyphen and its like print as nothing, so a parcel's label would
  // lack the line, and its invoice can't be drawn with one.
  it("takes signs that print as nothing for an empty field, and leaves them inside a name", () => {
    const nothing = {
      ...{ softHyphen: "\u00AD", zeroWidthSpace: "\u200B", joiner: "\u200D", mark: "\u200E" },
      ...{ variation: "\uFE0F", graphemeJoiner: "\u034F", hangulFiller: "\u3164" },
      ...{ blankBraille: "\u2800", tag: "\u{E0041}", several: "\u00AD \u2060\u00AD" },
    }
    for (const [name, value] of Object.entries(nothing)) {
      for (const field of ["first_name", "last_name", "address_1", "address_2", "city"] as const) {
        const { error } = AddressInput.safeParse({ ...asha, [field]: value })
        expect(
          error?.issues.map(({ message }) => message),
          `${name} in ${field}`
        ).toEqual([ADDRESS_FIELD_ERRORS[field]])
      }
      expect(AddressInput.parse({ ...asha, landmark: value }).landmark, name).toBeNull()
    }
    // Bengali and Hindi write some letters with a joiner between them.
    for (const first_name of ["\u09B0\u200D\u09CD\u09AF\u09BE", "\u0915\u094D\u200C\u0937"]) {
      expect(AddressInput.parse({ ...asha, first_name }).first_name).toBe(first_name)
    }
  })

  it("names every field's error in the interface's voice, with no apology", () => {
    for (const message of [
      ...Object.values(ADDRESS_FIELD_ERRORS),
      ...Object.values(ADDRESS_LENGTH_ERRORS),
      ...Object.values(ADDRESS_BODY_ERRORS),
      HIDDEN_CHARACTER_ERROR,
    ]) {
      expect(message).toMatch(/^[A-Z].*\.$/)
      expect(message).not.toMatch(/sorry|invalid|error/i)
    }
  })
})

// An address as the checkout writes it to Medusa.
const body = {
  first_name: "Asha",
  last_name: "Sen",
  phone: "+919876543210",
  address_1: "12 Lake Road",
  address_2: "Southern Avenue",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
  country_code: "in",
  metadata: { v: 1, landmark: null },
}

describe("AddressBody", () => {
  it("refuses a field that holds nothing to see, as it refuses an empty one", () => {
    const said = (address: object) =>
      AddressBody.safeParse(address).error?.issues.map(({ message }) => message)
    expect(said({ ...body, address_1: "\u00AD" })).toEqual([ADDRESS_FIELD_ERRORS.address_1])
    expect(said({ ...body, metadata: { v: 1, landmark: "\u00AD" } })).toEqual([
      ADDRESS_BODY_ERRORS.shape,
    ])
  })

  it("takes an address as the checkout writes it, with a landmark or without one", () => {
    expect(AddressBody.safeParse(body).success).toBe(true)
    const withLandmark = { ...body, metadata: { v: 1, landmark: "Opposite the lake" } }
    expect(AddressBody.safeParse(withLandmark).success).toBe(true)
  })

  it.each([
    [
      "a first name of 5,000 letters",
      { first_name: "x".repeat(5000) },
      "first_name",
      ADDRESS_LENGTH_ERRORS.first_name,
    ],
    ["a number that isn't one", { phone: "call me" }, "phone", ADDRESS_FIELD_ERRORS.phone],
    [
      "a state's name, not its code",
      { province: "West Bengal" },
      "province",
      ADDRESS_FIELD_ERRORS.province,
    ],
    [
      "a PIN code of letters",
      { postal_code: "ABCDEF" },
      "postal_code",
      ADDRESS_FIELD_ERRORS.postal_code,
    ],
    ["no street", { address_2: undefined }, "address_2", ADDRESS_FIELD_ERRORS.address_2],
    ["a tab inside a city", { city: "Kol\tkata" }, "city", HIDDEN_CHARACTER_ERROR],
  ])(
    "refuses %s with the sentence the checkout shows under that field",
    (_, change, field, sentence) => {
      const refused = AddressBody.safeParse({ ...body, ...change })
      expect(refused.error?.issues[0]?.path).toEqual([field])
      expect(refused.error?.issues[0]?.message).toBe(sentence)
    }
  )

  it("refuses a value the rule would still change: a space around a name, a tab at a city's end, a number as typed", () => {
    const answers = [
      { ...body, first_name: " Asha" },
      { ...body, city: "Kolkata\t" },
      { ...body, phone: "98765 43210" },
      { ...body, metadata: { v: 1, landmark: "" } },
    ].map((odd) => AddressBody.safeParse(odd).error?.issues[0]?.message)
    expect(answers).toEqual(Array(4).fill(ADDRESS_BODY_ERRORS.shape))
  })

  it("refuses a field the checkout never writes, an address by its id, and a country outside India", () => {
    const answers = [
      { ...body, company: "Lake Traders" },
      { ...body, id: "caaddr_01KD000000000000000000000Z" },
      { ...body, metadata: { v: 1, landmark: null, note: "Leave it at the gate" } },
      { ...body, metadata: { v: 2, landmark: null } },
      { ...body, metadata: { v: 1 } },
      "caaddr_01KD000000000000000000000Z",
      { ...body, country_code: "us" },
    ].map((odd) => AddressBody.safeParse(odd).error?.issues[0]?.message)
    const { shape, country } = ADDRESS_BODY_ERRORS
    expect(answers).toEqual([shape, shape, shape, shape, shape, shape, country])
  })
})

describe("AccountAddressBody", () => {
  it("takes the checkout's address, and whether it is the one to deliver to first, and nothing more", () => {
    const first = { ...body, is_default_shipping: true }
    expect(AccountAddressBody.safeParse(first).success).toBe(true)
    const billing = AccountAddressBody.safeParse({ ...body, is_default_billing: true })
    expect(billing.error?.issues[0]?.message).toBe(ADDRESS_BODY_ERRORS.shape)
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
