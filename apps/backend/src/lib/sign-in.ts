import type {
  AuthContext,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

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

/** A request on a route where Medusa's own check has run first, with the token it verified. */
type Verified = MedusaRequest & { auth_context?: AuthContext }

/**
 * Keeps Medusa's token refresh to a token that names no account yet: Register's, swapped once for
 * one that names the account it made (ADR 0094), and only once there is one (ADR 0130). Before the
 * account, Medusa's refresh would answer the emailed code's row. Every token lasts 30 days, so a
 * refresh of one that names an account, or of Admin's session, would turn a stolen token into a
 * fresh 30 days, as often as asked. Medusa's own check runs first on this route and leaves the
 * token it verified on the request, so the header is read once, as Medusa reads it, whatever its
 * case or spacing. A request that reaches here without that token is refused too.
 */
export async function refuseRenewals(
  req: Verified,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  if (req.session?.auth_context || req.auth_context?.actor_id !== "") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "A signed-in token isn't renewed.")
  }
  const identity = await req.scope
    .resolve(Modules.AUTH)
    .retrieveAuthIdentity(req.auth_context.auth_identity_id)
  const names = identity.app_metadata ?? {}
  if (!names.customer_id && !names.user_id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "There is no account to name yet.")
  }
  next()
}

/**
 * Keeps Medusa's session to Admin, whose dashboard trades its sign-in token for one (ADR 0094).
 * The shop's session is the token itself (ADR 0005). A session made from a shopper's token would
 * outlive it, since each request moves the session's end on and nothing reads the token's again,
 * so a stolen token could stay signed in past its 30 days. Medusa's own check runs first on this
 * route; a request that reaches here without the token it verified is refused too.
 */
export function refuseShopperSessions(
  req: Verified,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  if (req.auth_context?.actor_type !== "user") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Only Admin's sign-in makes a session.")
  }
  next()
}
