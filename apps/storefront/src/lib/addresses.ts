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
