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
