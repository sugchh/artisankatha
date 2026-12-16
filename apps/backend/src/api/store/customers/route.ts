import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { createCustomerAccountWorkflow } from "@medusajs/medusa/core-flows"
import { refetchCustomer } from "@medusajs/medusa/api/store/customers/helpers"

import { Refusal } from "../../../lib/errors"
import {
  passwordIdentityOf,
  registeredEmailOf,
  underEmailLock,
} from "../../../lib/password-identity"

// POST /store/customers: the store's own route at Medusa's path (ADR 0130), behind Medusa's own
// middlewares on it (a token that names no customer yet, and the body's schema). It makes the
// account for the sign-in that holds the token, only once its emailed code is confirmed, with the
// email that sign-in registered, never the body's, and Register's names. A guest record of the same
// email from before the account (a pre-launch order) stays as it is, beside the account. It runs
// under the email's lock, as Register's replacement does, so the two take their turns. Asked again
// for a sign-in that has its account, it answers that account, so a retry can finish the sign-in.
export async function POST(
  req: AuthenticatedMedusaRequest<HttpTypes.StoreCreateCustomer>,
  res: MedusaResponse
) {
  if (req.auth_context.actor_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This sign-in already has an account.")
  }
  const email = await registeredEmailOf(req.scope, req.auth_context.auth_identity_id)
  if (!email) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This sign-in can't make an account.")
  }
  const created = await underEmailLock(req.scope, email, async () => {
    const identity = await passwordIdentityOf(req.scope, email)
    if (identity?.auth_identity_id !== req.auth_context.auth_identity_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This sign-in can't make an account.")
    }
    // Never a shopper's account on the Admin's sign-in (ADR 0093).
    if (identity.user_id) throw new Refusal("admin_email")
    if (!identity.confirmed) throw new Refusal("verification_required", { reason: "not_confirmed" })
    // A retry after the account was made, but before its token was renewed: the same account.
    if (identity.customer_id) return { id: identity.customer_id }
    const { result } = await createCustomerAccountWorkflow(req.scope).run({
      input: {
        authIdentityId: identity.auth_identity_id,
        customerData: {
          email,
          first_name: req.validatedBody.first_name,
          last_name: req.validatedBody.last_name,
        },
      },
    })
    return result
  })
  res.json({ customer: await refetchCustomer(created.id, req.scope, req.queryConfig.fields) })
}
