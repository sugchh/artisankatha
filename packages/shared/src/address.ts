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

/** What a field says when it holds a character that nobody types, such as a tab or a NUL. */
export const HIDDEN_CHARACTER_ERROR = "Take out the hidden character, such as a tab."

/** What the backend says about an address that the checkout would never write. */
export const ADDRESS_BODY_ERRORS = {
  shape: "Send the address as the checkout writes it.",
  country: "The store delivers in India alone.",
} as const

// No control character, such as a tab or a NUL, and no half of a pair that makes one emoji.
// Postgres can't keep a NUL or a lone half, and a parcel's label prints none of them.
const shown = (value: string) => !/[\p{Cc}\p{Cs}]/u.test(value)

// The signs that print as nothing: a space of any kind, a soft hyphen, a joiner, a mark of direction, the
// blank letters of Korean and of Braille. One inside a name is the shopper's, since Bengali and Hindi join
// some letters with one.
const PRINTS_NOTHING = /^[\s\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]*$/u

/** Whether a text has anything in it that a reader sees. */
export const isSeen = (value: string) => !PRINTS_NOTHING.test(value)

// A field that is missing, isn't text or holds nothing to see says what an empty one says.
const text = (empty: string, long: string, max: number) =>
  z
    .string({ error: empty })
    .trim()
    .refine(isSeen, empty)
    .max(max, long)
    .refine(shown, HIDDEN_CHARACTER_ERROR)

export const AddressInput = z.object({
  first_name: text(ADDRESS_FIELD_ERRORS.first_name, ADDRESS_LENGTH_ERRORS.first_name, NAME_MAX),
  last_name: text(ADDRESS_FIELD_ERRORS.last_name, ADDRESS_LENGTH_ERRORS.last_name, NAME_MAX),
  // Ten digits that start with 6 to 9, however they were typed, kept as +91 and the ten.
  phone: z.string({ error: ADDRESS_FIELD_ERRORS.phone }).transform((value, context) => {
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
  // A landmark may be left out: a field with nothing to see in it is none.
  landmark: z
    .string()
    .trim()
    .max(LINE_MAX, ADDRESS_LENGTH_ERRORS.landmark)
    .refine(shown, HIDDEN_CHARACTER_ERROR)
    .transform((value) => (isSeen(value) ? value : null)),
  city: text(ADDRESS_FIELD_ERRORS.city, ADDRESS_LENGTH_ERRORS.city, CITY_MAX),
  // A code from the store's list of states, and never a name that someone typed.
  province: z
    .string({ error: ADDRESS_FIELD_ERRORS.province })
    .refine(isIndianStateCode, ADDRESS_FIELD_ERRORS.province),
  postal_code: z
    .string({ error: ADDRESS_FIELD_ERRORS.postal_code })
    .trim()
    .refine(isIndianPin, ADDRESS_FIELD_ERRORS.postal_code),
})

/** The address as it is kept: every field in its rule's shape. */
export type AddressInput = z.output<typeof AddressInput>

/**
 * A field of the rule, as the rule keeps it. The rule's refusals stand, and so does a value that the
 * rule would still change, such as a name with a space around it or a number as typed: the
 * checkout never writes one. `missing` is what a field that isn't there says.
 */
const asKept = (field: z.ZodType<unknown, string>, missing: string) =>
  z.string({ error: missing }).superRefine((value, context) => {
    const parsed = field.safeParse(value)
    for (const { message } of parsed.error?.issues ?? []) {
      context.addIssue({ code: "custom", message })
    }
    if (parsed.success && parsed.data !== value) {
      context.addIssue({ code: "custom", message: ADDRESS_BODY_ERRORS.shape })
    }
  })

const { shape: rule } = AddressInput
const ruled = (name: keyof typeof ADDRESS_FIELD_ERRORS & keyof typeof rule) =>
  asKept(rule[name], ADDRESS_FIELD_ERRORS[name])

/**
 * The address as the checkout writes it to Medusa, for a cart and for the account: each field as
 * the rule keeps it, in India, and the landmark in metadata, since Medusa's address has no field for
 * one. The backend reads every address write with it, so Postgres never gets an address that the
 * checkout wouldn't write (ADR 0099).
 */
export const AddressBody = z.strictObject(
  {
    first_name: ruled("first_name"),
    last_name: ruled("last_name"),
    phone: ruled("phone"),
    address_1: ruled("address_1"),
    address_2: ruled("address_2"),
    city: ruled("city"),
    province: ruled("province"),
    postal_code: ruled("postal_code"),
    country_code: z.literal("in", { error: ADDRESS_BODY_ERRORS.country }),
    metadata: z.strictObject(
      {
        v: z.literal(1, { error: ADDRESS_BODY_ERRORS.shape }),
        landmark: asKept(rule.landmark, ADDRESS_BODY_ERRORS.shape).nullable(),
      },
      { error: ADDRESS_BODY_ERRORS.shape }
    ),
  },
  { error: ADDRESS_BODY_ERRORS.shape }
)

/** What the checkout sends Medusa as an address. */
export type AddressBody = z.infer<typeof AddressBody>

/** An address the account keeps: the checkout's, and whether it is the one to deliver to first. */
export const AccountAddressBody = AddressBody.extend({
  is_default_shipping: z.boolean({ error: ADDRESS_BODY_ERRORS.shape }).optional(),
})

export type AccountAddressBody = z.infer<typeof AccountAddressBody>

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
export function formatIndianMobile(phone: string): string {
  const match = /^\+91(\d{5})(\d{5})$/.exec(phone)
  return match ? `+91 ${match[1]} ${match[2]}` : phone
}

/**
 * A phone number as a page or a document writes it, "+91 74777 93196", with no-break spaces, so a
 * line never ends inside it and whoever dials it reads it whole.
 */
export const phoneText = (number: string) => formatIndianMobile(number).replaceAll(" ", "\u00a0")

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
