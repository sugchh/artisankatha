import { toSignInMethodsDto, type SignInMethodsDTO } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { signInProvidersOf } from "../../../../../lib/password-identity"

// GET /store/customers/me/sign-in-methods (ADR 0134): the ways the signed-in account signs in, for
// Your details' Google and Password rows (lesson 121). A password sign-in and a Google sign-in
// that joined it are separate sign-ins, each naming the customer, and the token names only the one
// it was issued to, so this reads every sign-in that names the token's customer. Medusa's own
// check on /store/customers/me stands in front of it, so the customer is the token's, never the
// request's.
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<SignInMethodsDTO>) {
  res.json(toSignInMethodsDto(await signInProvidersOf(req.scope, req.auth_context.actor_id)))
}
