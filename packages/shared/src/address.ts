import { z } from "zod"

import { isEmail, normalizeEmail } from "./auth"
import { INDIAN_STATES, isIndianPin, isIndianStateCode, normalizeIndianMobile } from "./india"

// The one rule for a delivery address. The checkout's Server Function reads a form with it, and the
// backend can read a request with it too. Each refusal is the sentence the shopper reads under the
// field: one for a field left empty or mistyped, another for a value past its limit, so an empty
// field is never told about a length.

/** The most characters a name holds. */
export const NAME_MAX = 60
/** The most characters a line of an address and a city hold: the courier's limits. */
export const LINE_MAX = 80
export const CITY_MAX = 30

/** What each field says when it is empty or mistyped. */
export const ADDRESS_FIELD_ERRORS = {
  first_name: "Enter your first name.",
  last_name: "Enter your last name.",
  phone: "Enter a 10-digit mobile number.",
  email: "Enter an email address, like name@example.com.",
  address_1: "Enter the house, flat or building.",
  address_2: "Enter the street, area or locality.",
  city: "Enter the city or district.",
  province: "Choose a state.",
  postal_code: "Enter all 6 digits of your PIN code, like 700019.",
} as const

/** What each field says when its value is past its limit. */
export const ADDRESS_LENGTH_ERRORS = {
  first_name: `Keep your first name to ${NAME_MAX} characters.`,
  last_name: `Keep your last name to ${NAME_MAX} characters.`,
  address_1: `Keep the house, flat or building to ${LINE_MAX} characters.`,
  address_2: `Keep the street, area or locality to ${LINE_MAX} characters.`,
  landmark: `Keep the landmark to ${LINE_MAX} characters.`,
  city: `Keep the city or district to ${CITY_MAX} characters.`,
} as const

const text = (empty: string, long: string, max: number) =>
  z.string().trim().min(1, empty).max(max, long)

export const AddressInput = z.object({
  first_name: text(ADDRESS_FIELD_ERRORS.first_name, ADDRESS_LENGTH_ERRORS.first_name, NAME_MAX),
  last_name: text(ADDRESS_FIELD_ERRORS.last_name, ADDRESS_LENGTH_ERRORS.last_name, NAME_MAX),
  // Ten digits that start with 6 to 9, however they were typed, kept as +91 and the ten.
  phone: z.string().transform((value, context) => {
    const mobile = normalizeIndianMobile(value)
    if (mobile === null) {
      context.addIssue({ code: "custom", message: ADDRESS_FIELD_ERRORS.phone })
      return z.NEVER
    }
    return mobile
  }),
  // The same rule as Register's, so an account's email always passes.
  email: z.string().transform(normalizeEmail).refine(isEmail, ADDRESS_FIELD_ERRORS.email),
  address_1: text(ADDRESS_FIELD_ERRORS.address_1, ADDRESS_LENGTH_ERRORS.address_1, LINE_MAX),
  address_2: text(ADDRESS_FIELD_ERRORS.address_2, ADDRESS_LENGTH_ERRORS.address_2, LINE_MAX),
  // A landmark may be left out: an empty field is none.
  landmark: z
    .string()
    .trim()
    .max(LINE_MAX, ADDRESS_LENGTH_ERRORS.landmark)
    .transform((value) => (value === "" ? null : value)),
  city: text(ADDRESS_FIELD_ERRORS.city, ADDRESS_LENGTH_ERRORS.city, CITY_MAX),
  // A code from the store's list of states, and never a name that someone typed.
  province: z.string().refine(isIndianStateCode, ADDRESS_FIELD_ERRORS.province),
  postal_code: z.string().trim().refine(isIndianPin, ADDRESS_FIELD_ERRORS.postal_code),
})

/** The address as it is kept: every field in its rule's shape. */
export type AddressInput = z.output<typeof AddressInput>

/** What an address's lines are written from. */
export type AddressLike = Readonly<{
  first_name: string
  last_name: string
  address_1: string
  address_2: string
  landmark: string | null
  city: string
  province: string
  postal_code: string
  phone: string
}>

/** The ten digits of a number kept as +91 and ten digits, as the field shows them. Anything else as it is. */
export function indianMobileDigits(phone: string): string {
  return /^\+91\d{10}$/.test(phone) ? phone.slice(3) : phone
}

/** "+91 98765 43210": a number kept as +91 and ten digits, as it is read aloud. */
function formatIndianMobile(phone: string): string {
  const match = /^\+91(\d{5})(\d{5})$/.exec(phone)
  return match ? `+91 ${match[1]} ${match[2]}` : phone
}

/** The address as a parcel's label reads it: the name, the lines, the landmark, the place and the phone. */
export function addressLines(address: AddressLike): string[] {
  const state = INDIAN_STATES.find(({ code }) => code === address.province)?.name
  return [
    `${address.first_name} ${address.last_name}`.trim(),
    address.address_1,
    address.address_2,
    ...(address.landmark ? [address.landmark] : []),
    `${address.city}, ${state ?? address.province} ${address.postal_code}`,
    formatIndianMobile(address.phone),
  ]
}
