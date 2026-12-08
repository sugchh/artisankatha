import { medusa } from "@/lib/medusa/sdk"

// Register's calls to Medusa, on the server. Medusa's emailpass register keeps the password as a
// hash and answers a token that names no customer yet. The customer is made under that token, and
// Medusa's refresh then trades it for one that names the customer, with no second password check.

/** Registers the email and password with Medusa. Answers the registration's token. */
export async function startRegistration(
  credentials: Readonly<{ email: string; password: string }>
): Promise<string> {
  return medusa().auth.register("customer", "emailpass", credentials)
}

type NewCustomer = Readonly<{ email: string; first_name: string; last_name: string }>

/** Makes the customer under the registration's token. Answers the shopper's session token. */
export async function finishRegistration(token: string, customer: NewCustomer): Promise<string> {
  const { auth, store } = medusa()
  // The token travels in each call's own headers. The client every shopper shares keeps none.
  const bearer = { authorization: `Bearer ${token}` }
  await store.customer.create(customer, { fields: "id" }, bearer)
  const { token: session } = await auth.refresh(bearer)
  return session
}
