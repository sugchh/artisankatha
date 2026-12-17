import {
  indianMobileDigits,
  type AccountAddressBody,
  type AddressBody,
  type AddressInput,
} from "@artisankatha/shared"

/** An address's fields, in the order the checkout's form shows them and lists what to fix. */
export const ADDRESS_FIELD_NAMES = [
  "phone",
  "first_name",
  "last_name",
  "postal_code",
  "city",
  "province",
  "address_1",
  "address_2",
  "landmark",
] as const

export type AddressFieldName = (typeof ADDRESS_FIELD_NAMES)[number]

/** An address as the form's fields hold it: every field is text, and the phone is ten digits. */
export type AddressValues = Readonly<Record<AddressFieldName, string>>

/** The address that a form posts, each field as it was typed, and empty when the form has none. */
export function addressValuesOf(form: FormData): AddressValues {
  const typed = ADDRESS_FIELD_NAMES.map((name) => {
    const value = form.get(name)
    return [name, typeof value === "string" ? value : ""] as const
  })
  return Object.fromEntries(typed) as Record<AddressFieldName, string>
}

export const EMPTY_ADDRESS_VALUES: AddressValues = addressValuesOf(new FormData())

// No zod here: the checkout's island reads this file, and zod stays on the server.

/** An address as Medusa keeps it, a cart's, an order's or an account's. Medusa answers null for an empty field. */
export type KeptAddress = Readonly<{
  [Name in Exclude<AddressFieldName, "landmark">]?: string | null
}> &
  Readonly<{ metadata?: unknown }>

/** The landmark that an address keeps in its metadata, or null for none. */
export function landmarkOf({ metadata }: KeptAddress): string | null {
  const landmark = typeof metadata === "object" && metadata !== null && "landmark" in metadata
  return landmark && typeof metadata.landmark === "string" && metadata.landmark !== ""
    ? metadata.landmark
    : null
}

/** An address that Medusa keeps, as the form's fields show it: the phone as its ten digits. */
export function valuesOfKept(address: KeptAddress): AddressValues {
  return {
    first_name: address.first_name ?? "",
    last_name: address.last_name ?? "",
    phone: indianMobileDigits(address.phone ?? ""),
    address_1: address.address_1 ?? "",
    address_2: address.address_2 ?? "",
    landmark: landmarkOf(address) ?? "",
    city: address.city ?? "",
    province: address.province ?? "",
    postal_code: address.postal_code ?? "",
  }
}

/** An address of the account, as Medusa's customer routes answer it. */
type CustomerAddress = KeptAddress & Readonly<{ id: string; is_default_shipping: boolean }>

/** An address the account keeps: its id, whether it is the default, and its fields. */
export type SavedAddress = Readonly<{ id: string; isDefault: boolean; fields: AddressValues }>

/** The account's addresses as the form's fields, the default first, the rest in Medusa's order. */
export function savedAddresses(addresses: readonly CustomerAddress[]): SavedAddress[] {
  const saved = addresses.map((address) => ({
    id: address.id,
    isDefault: address.is_default_shipping,
    fields: valuesOfKept(address),
  }))
  return [...saved.filter(({ isDefault }) => isDefault), ...saved.filter((a) => !a.isDefault)]
}

/** An address by its first line and its city, as its card's buttons name it: "Flat 4B, Kolkata". */
export function addressPlace({ fields }: SavedAddress): string {
  return `${fields.address_1}, ${fields.city}`
}

/** The name of an address's Delete, which says the address it deletes. */
export function deleteLabel(address: SavedAddress): string {
  return `Delete the address at ${addressPlace(address)}`
}

// Every field but the phone: the number on a parcel is the contact's.
const PLACE = ADDRESS_FIELD_NAMES.filter((name) => name !== "phone")

/** Whether two addresses send a parcel to the same person at the same place, whatever the phone. */
export function sameAddress(a: AddressValues, b: AddressValues): boolean {
  return PLACE.every((name) => a[name].trim() === b[name].trim())
}

/** An address the shared rule parsed, without the email: the account's email is the account's. */
export type DeliveryAddress = Omit<AddressInput, "email">

/**
 * What every address write sends: the cart's delivery and billing address, and an address the
 * account keeps. The fields the shared rule parsed, in India, and the landmark in metadata, which
 * names its version, since Medusa's address has no field for a landmark. The backend refuses any
 * other shape (ADR 0099).
 */
export function addressBody(address: DeliveryAddress): AddressBody {
  return {
    first_name: address.first_name,
    last_name: address.last_name,
    phone: address.phone,
    address_1: address.address_1,
    address_2: address.address_2,
    city: address.city,
    province: address.province,
    postal_code: address.postal_code,
    country_code: "in",
    metadata: { v: 1, landmark: address.landmark },
  }
}

/**
 * An address the account keeps, as its write sends it: `addressBody`, and the default when
 * `asDefault` says so. The account's first address is its default, on the Addresses page and at the
 * checkout alike; a write that doesn't ask leaves the default where it is, and Medusa keeps one
 * default an account.
 */
export function savedAddressBody(address: DeliveryAddress, asDefault: boolean): AccountAddressBody {
  const body = addressBody(address)
  return asDefault ? { ...body, is_default_shipping: true } : body
}
