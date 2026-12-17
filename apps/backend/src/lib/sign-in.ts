import type {
  AuthContext,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { normalizeEmail } from "@artisankatha/shared"

import { passwordIdentityOf } from "./password-identity"
import { enforceAccountRateLimits } from "./rate-limit"

/**
 * Keeps Medusa's own sign-in route to Admin's password (ADR 0093). Medusa's route checks a password
 * for any kind of account the path names, read decoded, on GET as well as POST. So
 * /auth/%63ustomer/emailpass, a GET to the shop's path, or /auth/seller/emailpass would check a
 * shopper's password past the store's route and its count. The shop signs in on the store's own
 * route, a POST to /auth/customer/emailpass, which Medusa registers before this pattern. Google
 * starts for a shopper alone: Medusa lets a kind of account its list doesn't name use every
 * provider (ADR 0134). Other routes and providers on the pattern, such as /auth/token/refresh,
 * pass as they came.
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
  if (auth_provider === "google" && actor_type !== "customer") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found.")
  }
  next()
}

/**
 * Keeps Medusa's own reset to Admin's password (ADR 0131), as refuseOtherSignIns keeps its sign-in.
 * The shop's Forgot is the store's own route at /auth/customer/emailpass/reset-password, which
 * Medusa registers before this pattern. Another spelling of it, such as /auth/%63ustomer/…, is
 * refused: Medusa's route would put a shopper's token on its event bus. Admin's own reset counts
 * against Register's rows, and does nothing but answer for an email that names no Admin user: each
 * reset replaces the email's live link, so a shopper's link must never be replaced through it.
 */
export async function refuseOtherResets(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  const { actor_type, auth_provider } = req.params
  if (auth_provider !== "emailpass") return next()
  if (actor_type !== "user") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found.")
  }
  const body = req.body as { identifier?: unknown } | undefined
  const email = normalizeEmail(String(body?.identifier ?? ""))
  await enforceAccountRateLimits(req, "account_request", email)
  if (!(await passwordIdentityOf(req.scope, email))?.user_id) {
    res.sendStatus(201)
    return
  }
  next()
}

/**
 * Keeps Medusa's own save of a new password to Admin's (ADR 0131). The shop's save is the store's
 * own route at /auth/customer/emailpass/update, which checks the shared rule before it spends the
 * link; another spelling of it would reach Medusa's own route, which skips the rule. Medusa's own
 * check reads a link first on this pattern, so another spelling can spend a link, but never save.
 */
export function refuseOtherSaves(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const { actor_type, auth_provider } = req.params
  if (auth_provider === "emailpass" && actor_type !== "user") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found.")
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
