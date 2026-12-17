import {
  normalizeEmail,
  toSignInMethodsDto,
  type GoogleConnectBodyInput,
  type SignInMethodsDTO,
} from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import {
  signInOf,
  signInProvidersOf,
  tokenClaims,
  underEmailLock,
} from "../../../../../lib/password-identity"
import { joinGoogleWorkflow } from "../../../../../workflows/account/join-google"

// POST /store/customers/me/google: Connect Google on Your details (ADR 0136). Medusa's own
// authenticate("customer") stands in front of it, so the session names the account, and the body
// carries the token Medusa's Google callback answered for the sign-in the shopper just made in the
// same browser. That token is checked as Medusa checks a session's, and must name a Google
// sign-in. The sign-in joins the account when the email Google verified is the account's own,
// whoever hosts the address, through the same workflow as Sign in's join, which emails the notice.
// Asked again for a sign-in that already names this account, it answers the same without a second
// email. It runs under the email's lock, as the account routes do, so it takes its turn with a
// Sign in that makes an account for the same email.

const NOT_GOOGLE = "This isn't a Google sign-in."
const NOT_THIS_EMAIL = "This Google account's email isn't this account's."
const JOINED_ELSEWHERE = "This Google account signs in to another account."

export async function POST(
  req: AuthenticatedMedusaRequest<GoogleConnectBodyInput>,
  res: MedusaResponse<SignInMethodsDTO>
) {
  const customerId = req.auth_context.actor_id
  const claims = tokenClaims(req.scope, `Bearer ${req.validatedBody.token}`)
  const identityId = claims?.auth_identity_id
  if (typeof identityId !== "string")
    throw new MedusaError(MedusaError.Types.INVALID_DATA, NOT_GOOGLE)
  const signIn = await signInOf(req.scope, identityId)
  if (signIn?.provider !== "google")
    throw new MedusaError(MedusaError.Types.INVALID_DATA, NOT_GOOGLE)
  const customer = await req.scope
    .resolve(Modules.CUSTOMER)
    .retrieveCustomer(customerId, { select: ["email"] })
  if (normalizeEmail(customer.email) !== signIn.email) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, NOT_THIS_EMAIL)
  }
  await underEmailLock(req.scope, signIn.email, () =>
    joinOnce(req.scope, identityId, customerId, signIn.email)
  )
  res.json(toSignInMethodsDto(await signInProvidersOf(req.scope, customerId)))
}

/** Joins the Google sign-in to the account, unless it names the account already. */
async function joinOnce(
  container: MedusaContainer,
  identityId: string,
  customerId: string,
  email: string
): Promise<void> {
  const identity = await container.resolve(Modules.AUTH).retrieveAuthIdentity(identityId)
  const joined = identity.app_metadata?.customer_id
  if (joined === customerId) return
  if (joined) throw new MedusaError(MedusaError.Types.INVALID_DATA, JOINED_ELSEWHERE)
  await joinGoogleWorkflow(container).run({
    input: { auth_identity_id: identityId, customer_id: customerId, email },
  })
}
