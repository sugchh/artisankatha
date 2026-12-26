import { normalizeEmail, type GoogleConnectBodyInput } from "@artisankatha/shared"
import { z } from "zod"

import { claimsOf, customerIdOf, tokenPayload } from "@/lib/account"
import { readAccount } from "@/lib/data/account"
import { readCart, readOrderedBagId } from "@/lib/data/bag"
import { bearer, type Session } from "@/lib/data/session"
import type { GoogleAnswer } from "@/lib/details-form"
import { clearCartId } from "@/lib/medusa/cookies"
import { clientIpHeaders } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { finishRegistration } from "@/lib/register"

/** Ties a cart to a token's customer: Medusa's cart transfer. A cart already theirs stays so. */
export async function transferBag(cartId: string, token: string): Promise<void> {
  await medusa().store.cart.transferCart(cartId, { fields: "id" }, bearer({ token }))
}

/**
 * Moves the shopper's open bag, if any, to the customer who just signed in. The bag is read with
 * the new token, so Medusa answers it only when it is nobody's or already theirs (ADR 0098).
 * Another customer's cart, left in a shared browser, keeps its owner and its address, and this
 * browser forgets it (ADR 0092). A bag that is an order of theirs by now is kept, since the empty bag
 * names that order (ADR 0203).
 */
export async function moveBagToCustomer(token: string): Promise<void> {
  // The session cookie is written after this, so each read carries the token that just came back.
  const as = bearer({ token })
  const cart = await readCart([], as)
  if (cart) await transferBag(cart.id, token)
  else if (!(await readOrderedBagId(as))) await clearCartId()
}

// Google sign-in with Medusa, on the server (ADR 0134). Medusa starts the sign-in and keeps its
// state; Google sends its code back to the storefront's callback, which hands it to Medusa, which
// checks it with Google. A first sign-in's token names no customer yet: the backend makes the
// account, or joins it to the password account of its email, and Medusa's refresh trades the token
// for one that names the customer. Your details' Connect Google makes the same exchange as a
// connect run (ADR 0136): the email Google verified, which Medusa writes into the token, is
// compared with the signed-in account's first. Only the same email goes to the store's own route,
// which checks it again and joins Google to the account. Another email makes no call.

/** Google's address with Medusa's state in it, for /login/google to send the shopper to. */
export async function startGoogleSignIn(): Promise<URL> {
  const answer = await medusa().auth.login("customer", "google", {})
  if (typeof answer !== "object" || !("location" in answer)) {
    throw new Error("google_sign_in_started_without_location")
  }
  return new URL(answer.location)
}

/** Medusa's exchange of Google's code: the Google sign-in's token, maybe naming no customer yet. */
async function googleToken(code: string, state: string): Promise<string> {
  const token = await medusa().auth.callback("customer", "google", { code, state })
  if (typeof token !== "string") throw new Error("google_sign_in_answered_without_token")
  return token
}

/** Finishes a sign-in with Google's code and state: the session's token, the account made first. */
export async function finishGoogleSignIn(code: string, state: string): Promise<string> {
  const token = await googleToken(code, state)
  return customerIdOf(claimsOf(token)) ? token : finishRegistration(token)
}

// What the store reads of a Google sign-in's token, unchecked: the email Google verified. The
// backend checks the token's signature, and the email again, before it joins anything.
const GoogleProfile = z.object({ user_metadata: z.object({ email: z.string() }) })

/** The email in a Google sign-in's token, lowercased. Throws for a token that carries none. */
function googleEmailOf(token: string): string {
  return normalizeEmail(GoogleProfile.parse(tokenPayload(token)).user_metadata.email)
}

/**
 * Finishes a connect run for the account signed in (ADR 0136): Google joins it only when Google's
 * email is the account's own. The session stays as it was either way. A run that fails throws, as
 * does a token without Google's email, and the caller answers `failed`.
 */
export async function connectGoogle(
  code: string,
  state: string,
  session: Session
): Promise<Exclude<GoogleAnswer, "failed">> {
  const [token, account] = await Promise.all([googleToken(code, state), readAccount(session)])
  if (googleEmailOf(token) !== normalizeEmail(account.email)) return "other_email"
  const body: GoogleConnectBodyInput = { token }
  // The shopper's address, so the backend's limit on tries counts each shopper apart.
  const headers = { ...(await clientIpHeaders()), ...bearer(session) }
  await medusa().client.fetch("/store/customers/me/google", { method: "POST", headers, body })
  return "connected"
}
