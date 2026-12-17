import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  EMAIL_CODE,
  PASSWORD_PROBLEMS,
  normalizeEmail,
  passwordProblem,
  type RegisterBodyOutput,
} from "@artisankatha/shared"

import { Refusal } from "./errors"
import {
  bearerClaims,
  holdsItsEmail,
  passwordIdentityOf,
  registeredEmailOf,
  underEmailLock,
} from "./password-identity"
import { enforceAccountRateLimits, enforceRateLimit, redisCounter } from "./rate-limit"
import { redisClient } from "./redis"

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
 * body (ADR 0089). The try counts first, so a refused one counts too (ADR 0091). An email whose
 * sign-in holds it (an account, the Admin's, or a confirmed code) is answered plainly. A sign-in
 * that holds nothing is a registration nobody finished: it is deleted, its code with it, so nobody
 * keeps someone else's email unconfirmed, and Medusa registers the new one (ADR 0130).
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
  await underEmailLock(req.scope, email, () => replaceUnconfirmed(req.scope, email))
  // Medusa's route reads req.body, not req.validatedBody, so the lowered email goes back into it.
  req.body.email = email
  next()
}

/**
 * Answers account_exists for an email held for good, by how it signs in, and deletes a registration
 * nobody finished. An account that no password sign-in holds was made by Google, the one other way
 * to make one (ADR 0134).
 */
async function replaceUnconfirmed(container: MedusaContainer, email: string): Promise<void> {
  const identity = await passwordIdentityOf(container, email)
  if (identity && holdsItsEmail(identity)) {
    throw new Refusal("account_exists", { sign_in: "password" })
  }
  const [account] = await container
    .resolve(Modules.CUSTOMER)
    .listCustomers({ email, has_account: true }, { take: 1, select: ["id"] })
  if (account) throw new Refusal("account_exists", { sign_in: "google" })
  if (identity) {
    await container.resolve(Modules.AUTH).deleteAuthIdentities([identity.auth_identity_id])
  }
}

/**
 * A new code, on Medusa's own POST /auth/verification/request (ADR 0130): Register's rows of the
 * address and of the email, so registering an email again never buys its code emails a new hour.
 * The email is the raw body's, the one the provider sends to, lowercased as the provider lowers it.
 */
export async function limitCodeRequests(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const body = req.body as { entity_id?: unknown } | undefined
  const email = normalizeEmail(String(body?.entity_id ?? ""))
  await enforceAccountRateLimits(req, "account_request", email)
  next()
}

/**
 * Medusa's own two code routes, kept to the store's emailed code (ADR 0130): Medusa has a provider
 * of its own, whose code a request without a `code_provider` would ask for, over the shopper's own.
 */
export function requireEmailCodes(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const body = (req.body ?? {}) as { code_provider?: unknown; entity_type?: unknown }
  const asksForCode = req.path.endsWith("/request")
  if (
    body.code_provider !== EMAIL_CODE.provider ||
    (asksForCode && body.entity_type !== EMAIL_CODE.entity_type)
  ) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Only the emailed code is taken here.")
  }
  next()
}

/**
 * A try at a code, on Medusa's own POST /auth/verification/confirm (ADR 0130): counted for the
 * email the token's sign-in registered, so a new Register, which makes a new sign-in with five
 * tries of its own, never buys more guesses at one email than the row allows. A request without a
 * shopper's token passes, and Medusa's own check refuses it.
 */
export async function limitCodeConfirms(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const identityId = bearerClaims(req)?.auth_identity_id
  const email =
    typeof identityId === "string" ? await registeredEmailOf(req.scope, identityId) : undefined
  if (email) await enforceRateLimit(redisCounter(redisClient()), "code_confirm:email", email)
  next()
}
