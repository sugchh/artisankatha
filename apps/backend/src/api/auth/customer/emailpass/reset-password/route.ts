import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { PasswordResetBodyOutput } from "@artisankatha/shared"

import { sendPasswordLink } from "../../../../../lib/password"

// POST /auth/customer/emailpass/reset-password: Forgot, the store's own route at Medusa's path (ADR
// 0131), after the shared PasswordResetBody has parsed the body, the account rows have counted the
// request and its security check has passed (ADR 0135). It answers 201 at once, whatever the
// email, so neither the answer nor its time says whether the email has an account; the link goes
// after, straight through SES. Medusa's own route would put the token on its event bus, from where
// a notification would keep it on its row.
export async function POST(req: MedusaRequest<PasswordResetBodyOutput>, res: MedusaResponse) {
  res.sendStatus(201)
  await sendPasswordLink(req.scope, req.validatedBody.identifier)
}
