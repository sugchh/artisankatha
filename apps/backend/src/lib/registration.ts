import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  PASSWORD_PROBLEMS,
  customerMessage,
  passwordProblem,
  type RegisterBodyOutput,
} from "@artisankatha/shared"

import { enforceAccountRateLimits } from "./rate-limit"

/** Who may register on Medusa's own route: a shopper and an Admin user, each with a password. */
const OPEN_REGISTRATION = new Map([
  ["customer", "emailpass"],
  ["user", "emailpass"],
])

/**
 * Refuses a registration for a kind of account or a provider the store doesn't register. Medusa
 * lets any kind of account it has no rule for register, and an identity keyed by an email serves
 * every kind (ADR 0089).
 */
export function requireOpenRegistration(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const provider = OPEN_REGISTRATION.get(req.params.actor_type ?? "")
  if (provider === undefined || provider !== req.params.auth_provider) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This kind of account can't be registered."
    )
  }
  next()
}

/**
 * The store's check on Medusa's own register route, after the shared RegisterBody has parsed the
 * body (ADR 0089). The try counts first, so a refused one counts too (ADR 0091). Nothing here
 * deletes or joins a sign-in.
 */
export async function requireRegistration(
  req: MedusaRequest<RegisterBodyOutput>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const { email, password } = req.validatedBody
  await enforceAccountRateLimits(req, "account_request", email)
  const problem = passwordProblem(password, email)
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, PASSWORD_PROBLEMS[problem])
  if (await namesAnAccount(req.scope, email)) {
    throw new MedusaError(
      MedusaError.Types.DUPLICATE_ERROR,
      customerMessage("account_exists"),
      "account_exists"
    )
  }
  // Medusa's route reads req.body, not req.validatedBody, so the lowered email goes back into it.
  req.body.email = email
  next()
}

/**
 * Whether an email's sign-in already names an account: a shopper's, an Admin user's, or both.
 * Emailpass keys a sign-in by the email itself, so one lookup finds it. A sign-in that names none
 * is a registration left half-made, and Medusa finishes it when the same password comes again.
 */
async function namesAnAccount(container: MedusaContainer, email: string): Promise<boolean> {
  const [login] = await container
    .resolve(Modules.AUTH)
    .listProviderIdentities(
      { provider: "emailpass", entity_id: email },
      { relations: ["auth_identity"] }
    )
  return Object.keys(login?.auth_identity?.app_metadata ?? {}).length > 0
}
