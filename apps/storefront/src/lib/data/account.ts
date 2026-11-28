import { z } from "zod"

import { readSessionToken } from "@/lib/medusa/cookies"
import { isUnauthorized, readStore, storePath } from "@/lib/medusa/request"

/** The signed-in shopper: Medusa's id for them, and how a page names them. */
export type Customer = Readonly<{ id: string; email: string; name: string }>

/** What the Store API answers for the signed-in customer, as far as the store reads it. */
const CustomerAnswer = z.object({
  customer: z.object({
    id: z.string(),
    email: z.string(),
    first_name: z.string().nullish(),
    last_name: z.string().nullish(),
  }),
})

/** The signed-in shopper, or null when the cookie holds no token that Medusa accepts. */
export async function readCustomer(): Promise<Customer | null> {
  const token = await readSessionToken()
  if (!token) return null
  try {
    // The token travels in this call's own headers, and Medusa answers for its customer only.
    const query = { fields: "id,email,first_name,last_name" }
    const bearer = { authorization: `Bearer ${token}` }
    const path = storePath`/store/customers/me`
    const { customer } = await readStore(CustomerAnswer, path, query, bearer)
    const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ")
    return { id: customer.id, email: customer.email, name }
  } catch (error) {
    // Medusa no longer accepts this token, so nobody is signed in.
    if (isUnauthorized(error)) return null
    throw error
  }
}
