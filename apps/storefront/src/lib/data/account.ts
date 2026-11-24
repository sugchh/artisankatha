import { FetchError } from "@medusajs/js-sdk"

import { readSessionToken } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"

/** The signed-in shopper: Medusa's id for them, and how a page names them. */
export type Customer = Readonly<{ id: string; email: string; name: string }>

/** The signed-in shopper, or null when the cookie holds no token that Medusa accepts. */
export async function readCustomer(): Promise<Customer | null> {
  const token = await readSessionToken()
  if (!token) return null
  try {
    // The token travels in this call's own headers, and Medusa answers for its customer only.
    const { customer } = await medusa().store.customer.retrieve(
      { fields: "id,email,first_name,last_name" },
      { authorization: `Bearer ${token}` }
    )
    const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ")
    return { id: customer.id, email: customer.email, name }
  } catch (error) {
    // Medusa no longer accepts this token, so nobody is signed in.
    if (error instanceof FetchError && error.status === 401) return null
    throw error
  }
}
