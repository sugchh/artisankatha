import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"

// GET /store/customers/me/sign-in-methods (ADR 0134): the ways the signed-in account signs in, for
// Your details' Google and Password rows (lesson 121). A password sign-in and a Google sign-in
// that joined it are separate sign-ins, each naming the customer, and the token names only the one
// it was issued to, so this reads every sign-in that names the token's customer. Medusa's own
// check on /store/customers/me stands in front of it, so the customer is the token's, never the
// request's.

type SignInMethods = Readonly<{
  sign_in_methods: Readonly<{ google: boolean; password: boolean }>
}>

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<SignInMethods>) {
  const auth = req.scope.resolve(Modules.AUTH)
  const identities = await auth.listAuthIdentities(
    { app_metadata: { customer_id: req.auth_context.actor_id } },
    { relations: ["provider_identities"] }
  )
  const providers = new Set(
    identities.flatMap((identity) =>
      (identity.provider_identities ?? []).map((each) => each.provider)
    )
  )
  res.json({
    sign_in_methods: { google: providers.has("google"), password: providers.has("emailpass") },
  })
}
