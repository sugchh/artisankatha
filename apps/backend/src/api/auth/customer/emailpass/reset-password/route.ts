import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { PasswordLinkDTO, PasswordResetBodyOutput } from "@artisankatha/shared"

import { passwordLinkOf, passwordLinkState, sendPasswordLink } from "../../../../../lib/password"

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

// GET /auth/customer/emailpass/reset-password: what became of the password link whose token the
// request carries as its bearer, so no address and no log holds it. The storefront's Reset asks each
// time it is drawn (ADR 0215): live, used or replaced, and 401 for any other link, such as a forged
// one, refused before any read of the database. Asking spends nothing and counts against no limit: a
// caller without a link the store signed learns nothing. The answer is one link's alone, so no cache
// on the way keeps it.
export async function GET(req: MedusaRequest, res: MedusaResponse<PasswordLinkDTO>) {
  const link = await passwordLinkState(req.scope, passwordLinkOf(req))
  res.setHeader("Cache-Control", "private, no-store")
  res.json({ link })
}
