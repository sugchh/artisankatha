import type { RefundSentAgainDTO } from "@artisankatha/shared"
import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"

import { goesOut } from "../../../../../../../lib/answered"
import { pressSendAgain } from "../../../../../../../lib/order-refunds"

// POST /admin/orders/:id/refunds/:refund_id/send-again: Order operations' Send it again (ADR 0199), on a
// refund that Razorpay took and then failed. It answers what it sent. What it refuses it says in words
// that Admin shows.
export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<RefundSentAgainDTO>,
  next: MedusaNextFunction
) {
  const { id, refund_id } = req.params
  await pressSendAgain(req.scope, id!, refund_id!, async (error, sent) => {
    const out = goesOut(res)
    if (error) next(error)
    else res.json({ amount_paise: sent })
    return out
  })
}
