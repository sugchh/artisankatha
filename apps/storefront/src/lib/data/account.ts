import { cache } from "react"
import { z } from "zod"

import { readSessionToken } from "@/lib/medusa/cookies"
import { isUnauthorized, readStore, storePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

/** The signed-in shopper: Medusa's id for them, how a page names them, and their first name. */
export type Customer = Readonly<{ id: string; email: string; name: string; firstName: string }>

/** What the Store API answers for the signed-in customer, as far as the store reads it. */
const CustomerAnswer = z.object({
  customer: z.object({
    id: z.string(),
    email: z.string(),
    first_name: z.string().nullish(),
    last_name: z.string().nullish(),
  }),
})

/**
 * The signed-in shopper, or null when the cookie holds no token that Medusa accepts. React's cache
 * keeps the answer for the rest of one server render, so the header and the page read once.
 */
export const readCustomer = cache(async (): Promise<Customer | null> => {
  const token = await readSessionToken()
  if (!token) return null
  try {
    // The token travels in this call's own headers, and Medusa answers for its customer only.
    const query = { fields: "id,email,first_name,last_name" }
    const bearer = { authorization: `Bearer ${token}` }
    const path = storePath`/store/customers/me`
    const { customer } = await readStore(CustomerAnswer, path, query, bearer)
    const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ")
    const firstName = customer.first_name?.trim() ?? ""
    return { id: customer.id, email: customer.email, name, firstName }
  } catch (error) {
    // Medusa no longer accepts this token, so nobody is signed in.
    if (isUnauthorized(error)) return null
    throw error
  }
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
