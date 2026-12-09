import { randomInt, randomUUID } from "node:crypto"

import { CLIENT_IP_HEADER } from "@artisankatha/shared"

/** The booted backend's HTTP client, as the test runner hands it to a suite. */
type Api = Readonly<{
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

/** A request's config: its headers, and every answer handed back rather than thrown. */
export type Caller = { headers: Record<string, string>; validateStatus: () => boolean }

/** An address the storefront forwards as the shopper's, new each call, so no limit carries over. */
export const clientIp = () => `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`

/** A new shopper's email and Indian mobile number. */
export const shopper = () => ({
  email: `shopper-${randomUUID()}@example.com`,
  phone: `+919${randomInt(100_000_000, 999_999_999)}`,
})

const ACCOUNT_PASSWORD = "quiet-lantern-river"

/**
 * A new account, made as Register makes it and signed in through the store's own Sign in route.
 * `headers` carry the publishable key. Answers the header that carries the account's token.
 */
export async function accountHolder(
  api: Api,
  headers: Record<string, string>,
  email = shopper().email
): Promise<Record<string, string>> {
  const credentials = { email, password: ACCOUNT_PASSWORD }
  const from = { headers: { [CLIENT_IP_HEADER]: clientIp() } }
  const registered = await api.post("/auth/customer/emailpass/register", credentials, from)
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` })
  const customer = { email, first_name: "Asha", last_name: "Sen" }
  await api.post("/store/customers", customer, {
    headers: { ...headers, ...bearer(registered.data.token) },
  })
  const signedIn = await api.post("/auth/customer/emailpass", credentials, from)
  return bearer(signedIn.data.token)
}
