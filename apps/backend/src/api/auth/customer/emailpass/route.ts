import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AuthIdentityDTO } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  generateJwtTokenForAuthIdentity,
  generateJwtTokenWithChecks,
} from "@medusajs/medusa/api/auth/utils/generate-jwt-token"
import type { SignInBodyOutput } from "@artisankatha/shared"

import { Refusal } from "../../../../lib/errors"
import { checkAgainstNoHash } from "../../../../lib/password-hash"
import { enforceAccountRateLimits, forgetSignIn } from "../../../../lib/rate-limit"

// POST /auth/customer/emailpass: Sign in with a password, the store's route at Medusa's own path
// (ADR 0093), after the shared SignInBody has parsed the body. The try counts first, before any
// password is checked. Then the route checks the password and answers the token as Medusa's route
// does, with four differences: a wrong password and an unknown email get the one
// invalid_credentials, in the same time (ADR 0131); a sign-in that works is forgotten so the
// limit counts failures only; the Admin's email gets its plain answer and no token; and the answer
// holds the token alone. A sign-in whose account was never made still gets a token that names no
// customer: with `verification_required` while its emailed code waits, for Sign in's
// not_confirmed, and without it once the code is confirmed, so the storefront makes the account
// (ADR 0130). Medusa's own route refuses both under requireActorAssociation. A sign-in that
// already names a shopper's account gets its token without the code's check: its account was made
// once a code was confirmed, or before Register asked for one, and the check would lock the
// second kind out.
export async function POST(req: MedusaRequest<SignInBodyOutput>, res: MedusaResponse) {
  const { email, password } = req.validatedBody
  await enforceAccountRateLimits(req, "sign_in", email)
  const { success, authIdentity, mfaChallenge } = await req.scope
    .resolve(Modules.AUTH)
    .authenticate("emailpass", { body: { email, password } })
  if (!success || !authIdentity) {
    if (!(await hasSignIn(req, email))) await checkAgainstNoHash(password)
    throw new Refusal("invalid_credentials")
  }
  await forgetSignIn(req, email)
  if (isAdminOnly(authIdentity)) throw new Refusal("admin_email")
  const signIn = {
    authIdentity,
    mfaChallenge,
    actorType: "customer",
    authProvider: "emailpass",
  } as const
  const answer = authIdentity.app_metadata?.customer_id
    ? { token: await accountToken(req, signIn.authIdentity) }
    : await generateJwtTokenWithChecks(req.scope, signIn)
  // The token alone, and whether the emailed code still waits: never the code's row.
  res.json({
    token: answer.token,
    ...("verification_required" in answer && { verification_required: true }),
  })
}

/** A token that names the sign-in's account, signed as Medusa signs one. */
async function accountToken(req: MedusaRequest, authIdentity: AuthIdentityDTO): Promise<string> {
  const { http } = req.scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
  return generateJwtTokenForAuthIdentity(
    { authIdentity, actorType: "customer", authProvider: "emailpass", container: req.scope },
    { secret: http.jwtSecret as string, expiresIn: http.jwtExpiresIn, options: http.jwtOptions }
  )
}

/** Whether an email has a password sign-in at all, whatever its password. */
async function hasSignIn(req: MedusaRequest, email: string): Promise<boolean> {
  const logins = await req.scope
    .resolve(Modules.AUTH)
    .listProviderIdentities({ provider: "emailpass", entity_id: email }, { select: ["id"] })
  return logins.length > 0
}

/** Whether a sign-in names an Admin user and no shopper: the Admin's email, typed into the shop. */
function isAdminOnly(identity: AuthIdentityDTO): boolean {
  const names = identity.app_metadata ?? {}
  return Boolean(names.user_id) && !names.customer_id
}
