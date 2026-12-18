import { randomInt, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"

import { expect, type APIRequestContext, type BrowserContext } from "@playwright/test"

import { codeFor } from "./inbox"
import {
  BACKEND,
  CLIENT_IP_HEADER,
  KEY_FILE,
  STOREFRONT,
  TURNSTILE_TOKEN_HEADER,
  freshAddress,
} from "./stack/addresses"

// The shopper the journeys sign in as. The old store's CI stack makes one test customer when it
// starts. This stack's database is made empty at each run (stack/backend.sh), so each call
// registers a shopper of its own, named Test as the old one is, through the calls the storefront's
// Create account and Confirm email make: the code is read from the fake SES (ADR 0130). Each one's
// password is random, made for the run, so the repo holds none.

/** A shopper's email and password, made for one run. */
export type Credentials = Readonly<{ email: string; password: string }>

/**
 * A mobile number of the shopper's own, ten digits from 9, as the old store's journeys give each
 * shopper. A press of Pay holds the pieces for one phone at a time across bags (ADR 0137), so
 * journeys that share a number would refuse each other's Pay.
 */
export function freshMobile(): string {
  return `9${randomInt(100_000_000, 1_000_000_000)}`
}

/**
 * Registers a new shopper named Test, at a new address or the one given, and answers the email and
 * password it signs in with.
 */
export async function registerCiShopper(
  request: APIRequestContext,
  email = `ci-shopper-${randomUUID()}@artisankatha.test`
): Promise<Credentials> {
  const credentials = { email, password: randomUUID() }
  // From an address of its own, as Register's limit on tries counts ten an hour from one, and a
  // new code counts against the same row.
  const from = { [CLIENT_IP_HEADER]: freshAddress() }
  const registered = await request.post(`${BACKEND}/auth/customer/emailpass/register`, {
    // Any token passes the stack's test secret at the fake Cloudflare (ADR 0135).
    headers: { ...from, [TURNSTILE_TOKEN_HEADER]: "XXXX.DUMMY.TOKEN.XXXX" },
    data: credentials,
  })
  expect(registered.ok(), await registered.text()).toBe(true)
  const { token: registration } = (await registered.json()) as { token: string }
  const bearer = { authorization: `Bearer ${registration}` }
  const asked = await request.post(`${BACKEND}/auth/verification/request`, {
    headers: { ...from, ...bearer },
    data: { entity_id: email, entity_type: "email", code_provider: "email-otp" },
  })
  expect(asked.ok(), await asked.text()).toBe(true)
  const confirmed = await request.post(`${BACKEND}/auth/verification/confirm`, {
    headers: bearer,
    data: { code: await codeFor(email), code_provider: "email-otp" },
  })
  expect(confirmed.ok(), await confirmed.text()).toBe(true)
  const created = await request.post(`${BACKEND}/store/customers`, {
    headers: { ...bearer, "x-publishable-api-key": readFileSync(KEY_FILE, "utf8").trim() },
    data: { first_name: "Test", last_name: "Shopper" },
  })
  expect(created.ok(), await created.text()).toBe(true)
  return credentials
}

/**
 * Signs a browser context in as a new shopper named Test: the session cookie that Sign in sets.
 * Answers the shopper's email and password, so a journey can read the shopper's emails.
 */
export async function signInCiShopper(context: BrowserContext): Promise<Credentials> {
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
  return credentials
}
