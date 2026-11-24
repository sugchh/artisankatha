import { isIndianPin, isIndianStateCode, normalizeIndianMobile } from "@artisankatha/shared"

import { NAME_MAX, field } from "@/lib/account"

/** A delivery address in India. The names are Medusa's names for an address's fields. */
export type AskedAddress = Readonly<{
  first_name: string
  last_name: string
  phone: string
  address_1: string
  address_2: string
  city: string
  province: string
  postal_code: string
  country_code: "in"
}>

/** The most letters that a line of an address holds, and a city. The old store's limits. */
export const LINE_MAX = 80
export const CITY_MAX = 30

/** One field of a form that is filled in and fits its limit, or null. */
function line(form: FormData, name: string, max: number): string | null {
  const text = field(form, name)
  return text !== "" && text.length <= max ? text : null
}

/** The address that a form asks for, or null when a field is missing or breaks a rule. */
export function askedAddress(form: FormData): AskedAddress | null {
  const first_name = line(form, "first_name", NAME_MAX)
  const last_name = line(form, "last_name", NAME_MAX)
  const address_1 = line(form, "address_1", LINE_MAX)
  const address_2 = line(form, "address_2", LINE_MAX)
  const city = line(form, "city", CITY_MAX)
  // One number is kept in one spelling, however it was typed: +91 and ten digits.
  const phone = normalizeIndianMobile(field(form, "phone"))
  // The state is a code from the store's own list, and never a name that someone typed.
  const province = field(form, "province")
  const postal_code = field(form, "postal_code")

  if (!first_name || !last_name || !address_1 || !address_2 || !city || !phone) return null
  if (!isIndianStateCode(province) || !isIndianPin(postal_code)) return null
  const place = { address_1, address_2, city, province, postal_code, country_code: "in" } as const
  return { first_name, last_name, phone, ...place }
}
