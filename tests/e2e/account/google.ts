import { randomUUID } from "node:crypto"

import type { BrowserContext, Route } from "@playwright/test"

import { STOREFRONT } from "../stack/addresses"

// Google's side of Continue with Google for the end-to-end tier (04 F.7;
// ADR-226, ADR-227): a new Google account's code, and a route that plays
// Google's sign-in page, sending the browser back to the storefront's
// callback with the code and the state Google was given; the CI stack's
// network answers the backend's exchange with the Google fake.
//
// The old file comes whole (ADR 0134), on this stack's storefront. Until round 4's Docker stack,
// the backend reaches the fake Google through stack/google.mjs, which backend.sh preloads.

export const STOREFRONT_URL = STOREFRONT
const START = /\/login\/google(?:\?.*)?$/

/** A Google account the fake signs in, new each call, as the code the callback carries names it: a new email, or the one given. */
export const googleCode = (email = `shopper-${randomUUID()}@example.com`) =>
  Buffer.from(
    JSON.stringify({
      sub: `google-${randomUUID()}`,
      email,
      given_name: "Asha",
      family_name: "Sen",
      name: "Asha Sen",
    })
  ).toString("base64url")

/** Google's return to the storefront for the address the sign-in was sent to: the callback with the code and a state. */
export function callbackOf(googleUrl: string, code: string, state?: string): string {
  const google = new URL(googleUrl)
  const callback = new URL(google.searchParams.get("redirect_uri")!)
  callback.searchParams.set("code", code)
  callback.searchParams.set("state", state ?? google.searchParams.get("state")!)
  return callback.toString()
}

/**
 * Plays Google for the context. Playwright hands a route only the first
 * address of a redirect, so the route is on /login/google: it lets the
 * storefront answer, keeps the state cookie its answer sets, and stands in
 * for the trip to Google and back with `google`, given Google's address.
 */
export async function onGoogle(
  context: BrowserContext,
  google: (address: string, route: Route) => Promise<void>
) {
  await context.route(START, async (route) => {
    const started = await route.fetch({ maxRedirects: 0 })
    const address = started.headers()["location"] ?? ""
    if (!address.startsWith("https://accounts.google.com/"))
      return route.fulfill({ response: started })
    for (const { name, value } of started.headersArray()) {
      if (name.toLowerCase() !== "set-cookie") continue
      const [pair = ""] = value.split(";")
      const at = pair.indexOf("=")
      await context.addCookies([
        { name: pair.slice(0, at), value: pair.slice(at + 1), url: STOREFRONT_URL },
      ])
    }
    await google(address, route)
  })
}

/** Google signs the account in at once: back to the callback with its code and the state it was given, or another. */
export async function playGoogle(context: BrowserContext, code: string, state?: string) {
  await onGoogle(context, (address, route) =>
    route.fulfill({ status: 302, headers: { location: callbackOf(address, code, state) } })
  )
}
