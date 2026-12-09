import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Keeps Medusa's own sign-in route to Admin's password (ADR 0093). Medusa's route checks a password
 * for any kind of account the path names, read decoded, on GET as well as POST. So
 * /auth/%63ustomer/emailpass, a GET to the shop's path, or /auth/seller/emailpass would check a
 * shopper's password past the store's route and its count. The shop signs in on the store's own
 * route, a POST to /auth/customer/emailpass, which Medusa registers before this pattern. Other
 * routes and providers on the pattern, such as /auth/token/refresh, pass as they came.
 */
export function refuseOtherSignIns(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const { actor_type, auth_provider } = req.params
  if (auth_provider === "emailpass" && actor_type !== "user") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Sign in at /auth/customer/emailpass.")
  }
  next()
}

/**
 * Keeps Medusa's token refresh to a token that names no account yet: Register's, swapped once for
 * one that names the account it made (ADR 0094). Every token lasts 30 days, so a refresh of one
 * that names an account, or of Admin's session, would turn a stolen token into a fresh 30 days, as
 * often as asked. Medusa checks the token's signature after this.
 */
export function refuseRenewals(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  if (req.session?.auth_context || namesAnAccount(req.headers.authorization)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "A signed-in token isn't renewed.")
  }
  next()
}

/** Whether a bearer token's claims, read unchecked, name an account. */
function namesAnAccount(authorization: string | undefined): boolean {
  const payload = authorization?.match(/^Bearer [\w-]+\.([\w-]+)\.[\w-]+$/)?.[1]
  if (!payload) return false
  try {
    return Boolean(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).actor_id)
  } catch {
    // Not a token Medusa made: its own check refuses it.
    return false
  }
}
