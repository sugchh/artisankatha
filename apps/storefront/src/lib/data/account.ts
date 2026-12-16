import { indianMobileDigits } from "@artisankatha/shared"
import { cache } from "react"
import { z, type ZodType } from "zod"

import { savedAddresses, type SavedAddress } from "@/lib/addresses"
import { StoreAddress } from "@/lib/checkout"
import { bearer } from "@/lib/data/session"
import { readSessionToken } from "@/lib/medusa/cookies"
import { isUnauthorized, readStore, storePath, type StorePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

/** The signed-in shopper: Medusa's id for them, how a page names them, their names and their number. */
export type Customer = Readonly<{
  id: string
  email: string
  name: string
  firstName: string
  lastName: string
  /** The ten digits, or the empty text for an account without a number. */
  phone: string
}>

/**
 * Reads a Store API route about the signed-in shopper, with the session's token in this call's own
 * headers: Medusa answers for the token's customer only. Null when the cookie holds no token that
 * Medusa accepts, so nobody is signed in.
 */
async function readMine<T>(schema: ZodType<T>, path: StorePath, fields: string): Promise<T | null> {
  const token = await readSessionToken()
  if (!token) return null
  try {
    return await readStore(schema, path, { fields }, bearer({ token }))
  } catch (error) {
    if (isUnauthorized(error)) return null
    throw error
  }
}

/** What the Store API answers for the signed-in customer, as far as the store reads it. */
const CustomerAnswer = z.object({
  customer: z.object({
    id: z.string(),
    email: z.string(),
    first_name: z.string().nullish(),
    last_name: z.string().nullish(),
    phone: z.string().nullish(),
  }),
})

/**
 * The signed-in shopper, or null when nobody is signed in. React's cache keeps the answer for the
 * rest of one server render, so the header and the page read once.
 */
export const readCustomer = cache(async (): Promise<Customer | null> => {
  const path = storePath`/store/customers/me`
  const answer = await readMine(CustomerAnswer, path, "id,email,first_name,last_name,phone")
  if (!answer) return null
  const { customer } = answer
  const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ")
  const firstName = customer.first_name?.trim() ?? ""
  const lastName = customer.last_name?.trim() ?? ""
  const phone = indianMobileDigits(customer.phone ?? "")
  return { id: customer.id, email: customer.email, name, firstName, lastName, phone }
})

/**
 * Whether Medusa names the shopper the session is for: Sign in and Register send that shopper on
 * (ADR 0133). A read that fails counts as signed out, so the forms stay in reach while Medusa
 * doesn't answer. The header reports that failure, from the same read.
 */
export async function isSignedIn(): Promise<boolean> {
  try {
    return (await readCustomer()) !== null
  } catch {
    return false
  }
}

/** An address of the account, as Medusa's customer routes answer it. */
const CustomerAddress = StoreAddress.extend({ id: z.string(), is_default_shipping: z.boolean() })

/** What the Store API answers for the signed-in customer's addresses. */
const AddressesAnswer = z.object({ addresses: z.array(CustomerAddress) })

/** The addresses the signed-in shopper's account keeps, the default first. Read once in a render. */
export const readSavedAddresses = cache(async (): Promise<SavedAddress[]> => {
  const path = storePath`/store/customers/me/addresses`
  const fields = Object.keys(CustomerAddress.shape).join(",")
  const answer = await readMine(AddressesAnswer, path, fields)
  return answer ? savedAddresses(answer.addresses) : []
})

/** What the header's account link shows: the initial of the shopper's first name, and the name. */
export type HeaderAccount = Readonly<{ initial: string | null; firstName: string | null }>

/**
 * The header's account: null signed out, or the first name's initial and the name as written. A
 * read that fails otherwise is reported and shows the account without a name, so the header never
 * takes the page down with it. Read once in a render, so a failure is reported once.
 */
export const readHeaderAccount = cache(async (): Promise<HeaderAccount | null> => {
  try {
    const customer = await readCustomer()
    if (!customer) return null
    return { initial: initialOf(customer.firstName), firstName: customer.firstName || null }
  } catch (error) {
    reportFailure("account_read_failed", error)
    return { initial: null, firstName: null }
  }
})

/** The first letter of a name as a reader sees it, a whole grapheme, capitalised; null for none. */
function initialOf(name: string): string | null {
  const [first] = new Intl.Segmenter("en-IN", { granularity: "grapheme" }).segment(name)
  return first ? first.segment.toLocaleUpperCase("en-IN") : null
}
