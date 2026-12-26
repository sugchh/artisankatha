import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { signInAgainPath } from "@/lib/auth-return-path"
import { clearSessionToken } from "@/lib/medusa/cookies"

// What the store does once Medusa no longer takes the session that the cookie still holds: the account's
// password was saved elsewhere (ADR 0131), or the account was closed (ADR 0217). A page that shows without
// a shopper reads as signed out. What needs the shopper, their bag among it, asks for a sign-in: a page by
// way of /login/ended (ADR 0094), and a Server Function by itself.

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
 * For a Server Function whose call failed: drops a session that Medusa refused, and sends the shopper to
 * Sign in, which says so, and back to `here`. Any other failure comes back to the caller. It doesn't go by
 * /login/ended as a page does: Next.js follows a Server Function's redirect on the server, so the browser
 * would never hear that the cookie goes.
 */
export async function endSession(error: unknown, here: string): Promise<void> {
  if (!isUnauthorized(error)) return
  await clearSessionToken()
  redirect(signInAgainPath(here))
}
