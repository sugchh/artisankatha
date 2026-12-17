import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { HttpTypes, MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createCustomerAccountWorkflow } from "@medusajs/medusa/core-flows"
import { refetchCustomer } from "@medusajs/medusa/api/store/customers/helpers"

import { Refusal } from "../../../lib/errors"
import {
  googleHosts,
  holdsItsEmail,
  passwordIdentityOf,
  signInOf,
  underEmailLock,
  type SignIn,
} from "../../../lib/password-identity"
import { joinGoogleWorkflow } from "../../../workflows/account/join-google"

// POST /store/customers: the store's own route at Medusa's path (ADR 0130), behind Medusa's own
// middlewares on it (a token that names no customer yet, and the body's schema). It makes the
// account for the sign-in that holds the token, with the email that sign-in holds, never the
// body's: a password sign-in's only once its emailed code is confirmed, with Register's names, and
// a Google sign-in's with the email Google verified and its profile's names (ADR 0134). A Google
// sign-in with the email of a password account joins that account, when Google hosts the email. A
// guest record of the same email from before the account (a pre-launch order) stays as it is,
// beside the account. It runs under the email's lock, as Register's replacement does, so the two
// take their turns.

const HAS_ACCOUNT = "This sign-in already has an account."
const CANT_MAKE = "This sign-in can't make an account."

export async function POST(
  req: AuthenticatedMedusaRequest<HttpTypes.StoreCreateCustomer>,
  res: MedusaResponse
) {
  if (req.auth_context.actor_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, HAS_ACCOUNT)
  const identityId = req.auth_context.auth_identity_id
  const signIn = await signInOf(req.scope, identityId)
  if (!signIn) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CANT_MAKE)
  const created = await underEmailLock(req.scope, signIn.email, () =>
    signIn.provider === "google"
      ? googleAccount(req.scope, identityId, signIn)
      : passwordAccount(req.scope, identityId, signIn.email, req.validatedBody)
  )
  res.json({ customer: await refetchCustomer(created.id, req.scope, req.queryConfig.fields) })
}

type Account = Readonly<{ id: string }>

/**
 * A password sign-in's account, once its code is confirmed. Asked again for a sign-in that has its
 * account, it answers that account, so a retry can finish the sign-in.
 */
async function passwordAccount(
  container: MedusaContainer,
  identityId: string,
  email: string,
  names: HttpTypes.StoreCreateCustomer
): Promise<Account> {
  const identity = await passwordIdentityOf(container, email)
  if (identity?.auth_identity_id !== identityId) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CANT_MAKE)
  }
  // Never a shopper's account on the Admin's sign-in (ADR 0093).
  if (identity.user_id) throw new Refusal("admin_email")
  if (!identity.confirmed) throw new Refusal("verification_required", { reason: "not_confirmed" })
  // A retry after the account was made, but before its token was renewed: the same account.
  if (identity.customer_id) return { id: identity.customer_id }
  const { result } = await createCustomerAccountWorkflow(container).run({
    input: {
      authIdentityId: identityId,
      customerData: { email, first_name: names.first_name, last_name: names.last_name },
    },
  })
  return result
}

/**
 * A Google sign-in's account (ADR 0134). With the email of a password account, it joins that
 * account when Google hosts the email; for any other address it is refused, its sign-in deleted,
 * and the shopper signs in with the password. A password sign-in that holds the email without an
 * account (its code confirmed, the account not made yet) refuses it too, and one nobody confirmed
 * is deleted, as Register deletes it. Else it makes a new account. A Google sign-in comes back
 * already signed in once it has an account, so a second ask with an old token is refused.
 */
async function googleAccount(
  container: MedusaContainer,
  identityId: string,
  signIn: Extract<SignIn, { provider: "google" }>
): Promise<Account> {
  const auth = container.resolve(Modules.AUTH)
  const identity = await auth.retrieveAuthIdentity(identityId)
  if (identity.app_metadata?.customer_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, HAS_ACCOUNT)
  }
  const password = await passwordIdentityOf(container, signIn.email)
  // The Admin's email signs in to Admin alone, whichever way in (ADR 0093).
  if (password?.user_id) throw new Refusal("admin_email")
  if (password && holdsItsEmail(password)) {
    if (password.customer_id && googleHosts(signIn.email)) {
      const { result } = await joinGoogleWorkflow(container).run({
        input: {
          auth_identity_id: identityId,
          customer_id: password.customer_id,
          email: signIn.email,
        },
      })
      return result
    }
    await auth.deleteAuthIdentities([identityId])
    throw new Refusal("account_exists", { sign_in: "password" })
  }
  if (password) await auth.deleteAuthIdentities([password.auth_identity_id])
  const { result } = await createCustomerAccountWorkflow(container).run({
    input: { authIdentityId: identityId, customerData: { email: signIn.email, ...signIn.names } },
  })
  return result
}
