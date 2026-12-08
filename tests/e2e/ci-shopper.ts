import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"

import { expect, type APIRequestContext, type BrowserContext } from "@playwright/test"

import { BACKEND, CLIENT_IP_HEADER, KEY_FILE, STOREFRONT, freshAddress } from "./stack/addresses"

// The shopper the journeys sign in as. The old store's CI stack makes one test customer when it
// starts. This stack's database is made empty at each run (stack/backend.sh), so each call
// registers a shopper of its own, named Test as the old one is, through the same three Store API
// calls that the storefront's Create account makes. Each one's password is random, made for the
// run, so the repo holds none.

/** A shopper's email and password, made for one run. */
export type Credentials = Readonly<{ email: string; password: string }>

/** Registers a new shopper named Test, and answers the email and password it signs in with. */
export async function registerCiShopper(request: APIRequestContext): Promise<Credentials> {
  const email = `ci-shopper-${randomUUID()}@artisankatha.test`
  const credentials = { email, password: randomUUID() }
  // From an address of its own, as Register's limit on tries counts ten an hour from one.
  const registered = await request.post(`${BACKEND}/auth/customer/emailpass/register`, {
    headers: { [CLIENT_IP_HEADER]: freshAddress() },
    data: credentials,
  })
  expect(registered.ok(), await registered.text()).toBe(true)
  const { token: registration } = (await registered.json()) as { token: string }
  const created = await request.post(`${BACKEND}/store/customers`, {
    headers: {
      authorization: `Bearer ${registration}`,
      "x-publishable-api-key": readFileSync(KEY_FILE, "utf8").trim(),
    },
    data: { email, first_name: "Test", last_name: "Shopper" },
  })
  expect(created.ok(), await created.text()).toBe(true)
  return credentials
}

/** Signs a browser context in as a new shopper named Test: the session cookie that Sign in sets. */
export async function signInCiShopper(context: BrowserContext): Promise<void> {
  const credentials = await registerCiShopper(context.request)
  const signedIn = await context.request.post(`${BACKEND}/auth/customer/emailpass`, {
    data: credentials,
  })
  expect(signedIn.ok(), await signedIn.text()).toBe(true)
  const { token } = (await signedIn.json()) as { token: string }
  // The storefront's own cookie for a site on http, as lib/account.ts names it.
  await context.addCookies([
    { name: "ak_jwt", value: token, url: STOREFRONT, httpOnly: true, sameSite: "Lax" },
  ])
}
