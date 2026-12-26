import {
  PasswordLinkResponse,
  TURNSTILE_TOKEN_HEADER,
  type PasswordLinkDTO,
} from "@artisankatha/shared"
import { z } from "zod"

import { claimsOf, customerIdOf, isToken } from "@/lib/account"
import { OPENING_DEADLINE_MS, clientIpHeaders, isUnauthorized } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { RESET_TOKEN_MAX } from "@/lib/password-form"

// Sign in with a password, and set a new one through a password link, on the server. Each write
// goes through the store's routes at Medusa's emailpass paths, from the shopper's address, which
// the backend's limits count or clear (ADR 0093, ADR 0131). The SDK's own calls take no headers, so
// these call its fetch, as Register does.

const SignInAnswer = z.object({
  token: z.string(),
  /** Set for a sign-in whose emailed code was never confirmed (ADR 0130). */
  verification_required: z.boolean().optional(),
})

const TokenAnswer = z.object({ token: z.string() })

/** A token as the header each call carries: the client every shopper shares keeps none. */
const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

/**
 * The session for an email and a password: Medusa's token when it names a customer, or null for a
 * sign-in whose emailed code was never confirmed (ADR 0092, ADR 0130). A sign-in whose code was
 * confirmed but whose account was never made makes the account first, with no names, and trades
 * the token for one that names it. A refusal throws Medusa's error, and a token that isn't of
 * Medusa's shape throws too, so Sign in reports it.
 */
export async function signInWithPassword(email: string, password: string): Promise<string | null> {
  const answer: unknown = await medusa().client.fetch("/auth/customer/emailpass", {
    method: "POST",
    body: { email, password },
    headers: await clientIpHeaders(),
  })
  const { token, verification_required } = SignInAnswer.parse(answer)
  if (verification_required) return null
  if (customerIdOf(claimsOf(token))) return token
  const { auth, store } = medusa()
  await store.customer.create({}, {}, bearer(token))
  return TokenAnswer.parse(await auth.refresh(bearer(token))).token
}

/**
 * Asks the store's Forgot route for a password link, with the security check's token (ADR 0135):
 * it answers the same whatever the email.
 */
export async function requestPasswordReset({
  email,
  turnstileToken,
}: Readonly<{ email: string; turnstileToken: string }>): Promise<void> {
  await medusa().client.fetch("/auth/customer/emailpass/reset-password", {
    method: "POST",
    body: { identifier: email },
    // The route answers 201 with no JSON.
    headers: {
      accept: "text/plain",
      ...(await clientIpHeaders()),
      [TURNSTILE_TOKEN_HEADER]: turnstileToken,
    },
  })
}

/** What became of a password link: what the backend says of it, or that its time is over. */
export type LinkState = PasswordLinkDTO["link"] | "expired"

/**
 * Asks the backend what became of a password link, which never spends it (ADR 0215): the token goes
 * in a header, never in an address that a log keeps. One the backend refuses has expired, for all
 * that it says. Reset asks as it opens, so it waits no longer than a page that opens may, and any
 * other failure throws.
 */
export async function askAboutLink(resetToken: string): Promise<LinkState> {
  try {
    const answer: unknown = await medusa().client.fetch("/auth/customer/emailpass/reset-password", {
      headers: bearer(resetToken),
      signal: AbortSignal.timeout(OPENING_DEADLINE_MS),
    })
    return PasswordLinkResponse.parse(answer).link
  } catch (error) {
    if (isUnauthorized(error)) return "expired"
    throw error
  }
}

/**
 * Saves a new password under a password link's token, which the backend spends, from the shopper's
 * address, whose Sign in count the save clears.
 */
export async function saveNewPassword(resetToken: string, password: string): Promise<void> {
  await medusa().client.fetch("/auth/customer/emailpass/update", {
    method: "POST",
    body: { password },
    headers: { ...(await clientIpHeaders()), ...bearer(resetToken) },
  })
}

const ResetClaims = z.object({
  purpose: z.literal("reset"),
  entity_id: z.string(),
  exp: z.number(),
})

/**
 * The email a password link is for, read from its token and not checked (its signature is the
 * backend's to check, as Reset opens and again as the password is saved), or null for a token that is
 * no password link, is longer than any of the store's or whose 15 minutes have passed at an instant in
 * seconds since the epoch.
 */
export function resetClaimsOf(
  token: string,
  nowSeconds: number
): Readonly<{ email: string }> | null {
  if (!isToken(token) || token.length > RESET_TOKEN_MAX) return null
  try {
    const payload = Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")
    const claims = ResetClaims.parse(JSON.parse(payload))
    return claims.exp > nowSeconds ? { email: claims.entity_id } : null
  } catch {
    return null
  }
}
