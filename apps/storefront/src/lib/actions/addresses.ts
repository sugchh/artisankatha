"use server"

import { isIndianPin } from "@artisankatha/shared"
import { redirect } from "next/navigation"
import { z } from "zod"

import { field } from "@/lib/account"
import type { GuardCode } from "@/lib/action-state"
import {
  addressValuesOf,
  savedAddressBody,
  type AddressFieldName,
  type AddressValues,
  type SavedAddress,
} from "@/lib/addresses"
import {
  TypedAddress,
  lookupAnswer,
  problemsHeading,
  type DeliveryLookupAnswer,
} from "@/lib/checkout"
import { readAccount, readForAccount } from "@/lib/data/account"
import {
  invalidPin,
  pinLookupFailure,
  readPincode,
  type PinLookupFailure,
} from "@/lib/data/pincode"
import { NO_BAG } from "@/lib/data/saved-pin"
import { bearer, type Bearer } from "@/lib/data/session"
import { isNotFound, isUnauthorized } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"

// The Addresses page's Server Functions (ADR 0136), each for the signed-in shopper: one whose
// session has ended goes to Sign in and back to the page it came from (readForAccount). Save reads
// the address by the checkout's rule before it calls Medusa's own customer address routes, so the
// account keeps no address the checkout would refuse. The account's first address becomes its
// default, and the box makes any other one the default, which Medusa then keeps to one. Make
// default and Delete are plain forms on the page's cards that work before any script runs, and
// each goes back to the Addresses page, which reads the account again. Medusa answers 404 for an
// address of another account. The backend takes an address only whole (ADR 0099), so Make default
// sends the address it makes the default. The PIN code's lookup fills the form's state and city,
// as the checkout's does, without a bag.

const ADDRESSES = "/account/addresses"
const QUERY = { fields: "id" }

/** The page an address's form is on: Add an address, or the address's own Edit. */
const formPage = (id: string) => (id ? `${ADDRESSES}/${id}` : `${ADDRESSES}/new`)

/**
 * The form's fields as posted, every one text, the box "on" while ticked, so a refused save keeps
 * them.
 */
export type AddressFormValues = AddressValues & Readonly<{ make_default: string }>

/** What a press of Save address answers, when it doesn't go back to the Addresses page. */
export type AddressFormState = Readonly<{
  ok: false
  code: "invalid_address" | "save_failed" | GuardCode
  message: string
  /** Each refused field's sentence. */
  errors?: Readonly<Partial<Record<AddressFieldName, string>>>
  fields: AddressFormValues
}> | null

const SAVE_FAILED = "We couldn't save the address just now. Try again in a moment."

// A Medusa id's shape: a prefix in small letters, "_", then letters and digits ("cuaddr_…" for an
// account's address). A posted id goes into the backend's path only in that shape, so it can't
// reach another route (ADR 0034).
const ADDRESS_ID = /^[a-z]+_[0-9A-Za-z]+$/

/**
 * Save address: a new address joins the account, or an edit replaces the address it names. A
 * refused field comes back with its sentence, and every refusal with every field as it was typed.
 */
export async function saveAddress(
  _previous: AddressFormState,
  formData: FormData
): Promise<AddressFormState> {
  const fields = { ...addressValuesOf(formData), make_default: field(formData, "make_default") }
  const id = field(formData, "address_id")
  if (id && !ADDRESS_ID.test(id))
    return { ok: false, code: "save_failed", message: SAVE_FAILED, fields }
  const parsed = TypedAddress.safeParse(fields)
  if (!parsed.success) {
    // Each field's first refusal, the sentence shown under it.
    const refused = Object.entries(z.flattenError(parsed.error).fieldErrors)
    const errors = Object.fromEntries(refused.map(([name, all]) => [name, all?.[0]]))
    const message = problemsHeading(refused.length)
    return { ok: false, code: "invalid_address", message, errors, fields }
  }

  const saved = await readForAccount(formPage(id), async (session) => {
    const { customer } = medusa().store
    const as = bearer(session)
    // The box asks, or the account's first address becomes its default. An edit leaves the
    // default where it is unless the box asks.
    const first = !id && (await readAccount(session)).addresses.length === 0
    const body = savedAddressBody(parsed.data, fields.make_default === "on" || first)
    try {
      if (id) await customer.updateAddress(id, body, QUERY, as)
      else await customer.createAddress(body, QUERY, as)
      return true
    } catch (error) {
      // An ended session goes to Sign in and back (readForAccount).
      if (isUnauthorized(error)) throw error
      reportFailure("address_save_failed", error)
      return false
    }
  })
  if (!saved) return { ok: false, code: "save_failed", message: SAVE_FAILED, fields }
  redirect(ADDRESSES)
}

/**
 * Writes a saved address whole as the account's default. Answers false for one the rule refuses.
 */
async function makeDefault(address: SavedAddress, as: Bearer): Promise<boolean> {
  const parsed = TypedAddress.safeParse(address.fields)
  if (!parsed.success) return false
  const body = savedAddressBody(parsed.data, true)
  await medusa().store.customer.updateAddress(address.id, body, QUERY, as)
  return true
}

/**
 * Make default: the address on the card becomes the account's default. One that is no longer the
 * account's changes nothing. One the rule refuses, such as an address made in Admin with no mobile
 * number, opens its Edit, where Save address with the box ticked makes it the default.
 */
export async function makeDefaultAddress(formData: FormData): Promise<void> {
  const id = field(formData, "address_id")
  const made = await readForAccount(ADDRESSES, async (session) => {
    const { addresses } = await readAccount(session)
    const address = addresses.find((saved) => saved.id === id)
    return address ? makeDefault(address, bearer(session)) : true
  })
  redirect(made ? ADDRESSES : formPage(id))
}

/**
 * Delete: the address on the card leaves the account, and one already gone is gone. Deleting the
 * default makes the next address the rule takes the default, since checkout chooses the default
 * and Medusa leaves an account without one.
 */
export async function deleteAddress(formData: FormData): Promise<void> {
  const id = field(formData, "address_id")
  if (!ADDRESS_ID.test(id)) redirect(ADDRESSES)
  await readForAccount(ADDRESSES, async (session) => {
    const as = bearer(session)
    const { addresses } = await readAccount(session)
    try {
      await medusa().store.customer.deleteAddress(id, as)
    } catch (error) {
      if (!isNotFound(error)) throw error
    }
    if (!addresses.find((address) => address.id === id)?.isDefault) return
    for (const next of addresses) {
      if (next.id !== id && (await makeDefault(next, as))) return
    }
  })
  redirect(ADDRESSES)
}

/** What the form's PIN code lookup answers its island, with the PIN code it was for. */
export type AddressPinState =
  | DeliveryLookupAnswer
  | PinLookupFailure
  | Readonly<{ ok: false; code: GuardCode; message: string; pincode: string }>
  | null

/**
 * The form's PIN code lookup: the island posts the PIN code its field holds once it has six digits.
 * The route answers the PIN code's state and district, and whether a courier serves it.
 */
export async function lookupAddressPin(
  _previous: AddressPinState,
  formData: FormData
): Promise<AddressPinState> {
  const pincode = field(formData, "postal_code")
  if (!isIndianPin(pincode)) return invalidPin(pincode)
  try {
    return lookupAnswer(pincode, await readPincode(pincode, NO_BAG))
  } catch (error) {
    return pinLookupFailure(error, pincode, "address_pin_lookup_failed")
  }
}
