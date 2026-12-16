import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  PASSWORD_PROBLEMS,
  passwordProblem,
  type NewPasswordBodyOutput,
} from "@artisankatha/shared"

import { passwordLinkOf } from "../../../../../lib/password"
import { passwordIdentityOf } from "../../../../../lib/password-identity"
import { clearSignInLimits } from "../../../../../lib/rate-limit"

// POST /auth/customer/emailpass/update: saving a new password through the emailed link, the store's
// own route at Medusa's path (ADR 0131). Medusa's own check spends the link before anything else,
// so a password the rule refuses would cost the shopper the link. This route does that check and
// Medusa's route in an order of its own:
// 1. The link's token is read and checked without spending it.
// 2. The shared password rule is checked for the link's email, so a refused password (400 with the
//    rule's words) leaves the link working.
// 3. The link is spent through the auth module, refused as Medusa refuses it (401) when it was
//    spent before, and the password is saved as Medusa's route saves it. Emailpass writes the time
//    it was saved, and every token issued before that second is refused from then on.
// 4. Sign in's counts for the email and the address are cleared, so a shopper locked out by wrong
//    guesses signs in with the new password.
export async function POST(req: MedusaRequest<NewPasswordBodyOutput>, res: MedusaResponse) {
  const { email, jti } = passwordLinkOf(req)
  const { password } = req.validatedBody
  const problem = passwordProblem(password, email)
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, PASSWORD_PROBLEMS[problem])
  // The shop never changes the Admin's password, whatever link comes (ADR 0093).
  const identity = await passwordIdentityOf(req.scope, email)
  if (!identity?.customer_id || identity.user_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Invalid token")
  }

  const auth = req.scope.resolve(Modules.AUTH)
  try {
    await auth.consumePasswordResetToken({ jti, provider: "emailpass", entity_id: email })
  } catch {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Invalid token")
  }
  // The module's own call, as Medusa's route makes it: a workflow's input may be kept by its
  // engine, and a password never is.
  const { success, error } = await auth.updateProvider("emailpass", { entity_id: email, password })
  if (!success) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, error ?? "Unauthorized")

  await clearSignInLimits(req, email)
  res.json({ success: true })
}
