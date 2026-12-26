import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { recheckSessionPath } from "@/lib/auth-return-path"

// What the store does once Medusa no longer takes the session that the cookie still holds: the account's
// password was saved elsewhere (ADR 0131), or the account was closed (ADR 0215). A page that shows without
// a shopper reads as signed out, and what needs the shopper, their bag among it, asks for a sign-in.

/** Whether a call failed because Medusa no longer accepts the shopper's token. */
export function isUnauthorized(error: unknown): boolean {
  return error instanceof FetchError && error.status === 401
}

/** For a read of the shopper's own on a page that shows without them: none once the session is over. */
export function noneOnceEnded(error: unknown): null {
  if (isUnauthorized(error)) return null
  throw error
}

/**
 * Sends a shopper whose session is over to Sign in and back to `here`, by way of /login/ended, which drops
 * the session (ADR 0094). Any other failure comes back to the caller.
 */
export function signInOnceEnded(error: unknown, here: string): void {
  if (isUnauthorized(error)) redirect(recheckSessionPath(here))
}
