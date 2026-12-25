import type { OnlinePaymentDTO } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readOnlineClosed } from "../../../../../lib/pay-limits"
import type { ClosedUntil } from "../../../../../modules/checkout/pay-limits"

// GET /store/customers/me/online-payment (ADR 0195): whether the signed-in account can pay online now, or
// why not and from when, so the checkout says it before a press of Pay, or in the words of one that was
// refused. The press is refused by the same rule. Until when a payment of the account is open is beside it,
// for a press for another bag (ADR 0204). Medusa's own check on /store/customers/me stands in front of it,
// so the customer is the token's.
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<OnlinePaymentDTO>) {
  const { closed, press, open } = await readOnlineClosed(req.scope, req.auth_context.actor_id)
  res.json({
    closed: answerOf(closed),
    press: answerOf(press),
    open_payment: open && { ends_at: new Date(open.expires_at).toISOString() },
  })
}

const answerOf = (closed: ClosedUntil | null) =>
  closed && { reason: closed.reason, opens_at: closed.opens_at.toISOString() }
