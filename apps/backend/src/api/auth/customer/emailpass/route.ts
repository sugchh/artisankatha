import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AuthIdentityDTO } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { generateJwtTokenWithChecks } from "@medusajs/medusa/api/auth/utils/generate-jwt-token"
import type { SignInBodyOutput } from "@artisankatha/shared"

import { Refusal } from "../../../../lib/errors"
import { enforceAccountRateLimits, forgetSignIn } from "../../../../lib/rate-limit"

// POST /auth/customer/emailpass: Sign in with a password, the store's route at Medusa's own path
// (ADR 0093), after the shared SignInBody has parsed the body. The try counts first, before any
// password is checked. Then the route checks the password and answers the token as Medusa's route
// does, with three differences: a wrong password and an unknown email get the one
// invalid_credentials, a sign-in that works is forgotten so the limit counts failures only, and
// the Admin's email gets its plain answer and no token. A sign-in whose account was never made
// still gets a token that names no customer, for Sign in's not_confirmed: Medusa's own route
// refuses that one under requireActorAssociation.
export async function POST(req: MedusaRequest<SignInBodyOutput>, res: MedusaResponse) {
  const { email, password } = req.validatedBody
  await enforceAccountRateLimits(req, "sign_in", email)
  const { success, authIdentity, mfaChallenge } = await req.scope
    .resolve(Modules.AUTH)
    .authenticate("emailpass", { body: { email, password } })
  if (!success || !authIdentity) throw new Refusal("invalid_credentials")
  await forgetSignIn(req, email)
  if (isAdminOnly(authIdentity)) throw new Refusal("admin_email")
  res.json(
    await generateJwtTokenWithChecks(req.scope, {
      authIdentity,
      mfaChallenge,
      actorType: "customer",
      authProvider: "emailpass",
    })
  )
}

/** Whether a sign-in names an Admin user and no shopper: the Admin's email, typed into the shop. */
function isAdminOnly(identity: AuthIdentityDTO): boolean {
  const names = identity.app_metadata ?? {}
  return Boolean(names.user_id) && !names.customer_id
}
