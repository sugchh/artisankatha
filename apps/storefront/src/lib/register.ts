import { EMAIL_CODE, TURNSTILE_TOKEN_HEADER } from "@artisankatha/shared"
import { z } from "zod"

import { clientIpHeaders } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"

// Register's calls to Medusa, on the server. Medusa's emailpass register keeps the password as a
// hash and answers a token that names no customer yet. Medusa's verification routes send and
// confirm the emailed code under that token (ADR 0130). Once the code is confirmed the customer is
// made under it, and Medusa's refresh then trades it for one that names the customer, with no
// second password check.

const TokenAnswer = z.object({ token: z.string() })

type Started = Readonly<{ email: string; password: string; turnstileToken: string }>

/**
 * Registers the email and password with Medusa, from the shopper's address, which the backend's
 * limit counts (ADR 0091), with the security check's token, which the backend asks Cloudflare
 * about (ADR 0135). The SDK's own register takes no headers, so this calls its fetch. Answers the
 * registration's token.
 */
export async function startRegistration({
  email,
  password,
  turnstileToken,
}: Started): Promise<string> {
  const answer: unknown = await medusa().client.fetch("/auth/customer/emailpass/register", {
    method: "POST",
    body: { email, password },
    headers: { ...(await clientIpHeaders()), [TURNSTILE_TOKEN_HEADER]: turnstileToken },
  })
  return TokenAnswer.parse(answer).token
}

/** A token as the header each call carries: the client every shopper shares keeps none. */
const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

/**
 * Emails a new code to the email the registration was made with, from the shopper's address, which
 * the backend counts against Register's rows.
 */
export async function sendEmailCode(token: string, email: string): Promise<void> {
  await medusa().auth.verification.request(
    { entity_id: email, entity_type: EMAIL_CODE.entity_type, code_provider: EMAIL_CODE.provider },
    { ...(await clientIpHeaders()), ...bearer(token) }
  )
}

/** Confirms the code the shopper typed, under the registration's token. */
export async function confirmEmailCode(token: string, code: string): Promise<void> {
  await medusa().auth.verification.confirm(
    { code, code_provider: EMAIL_CODE.provider },
    bearer(token)
  )
}

type Names = Readonly<{ first_name: string; last_name: string }>

/**
 * Makes the customer under the registration's token, once its code is confirmed: the backend takes
 * the email from the sign-in, so only the names go, and none for a Google sign-in, whose profile
 * has them (ADR 0134). Answers the shopper's session token.
 */
export async function finishRegistration(
  token: string,
  names: Partial<Names> = {}
): Promise<string> {
  const { auth, store } = medusa()
  await store.customer.create(names, { fields: "id" }, bearer(token))
  const { token: session } = await auth.refresh(bearer(token))
  return session
}
