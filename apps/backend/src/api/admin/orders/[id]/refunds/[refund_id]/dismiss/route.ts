import type { RefundDismissedDTO } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { pressDismiss } from "../../../../../../../lib/order-refunds"

// POST /admin/orders/:id/refunds/:refund_id/dismiss: Order operations' Dismiss (ADR 0200), on a refund that
// waits for the operator, who is told of it no more. It answers the refund's id. What it refuses it says in
// words that Admin shows.
export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<RefundDismissedDTO>
) {
  const { id, refund_id } = req.params
  await pressDismiss(req.scope, id!, refund_id!, req.auth_context.actor_id)
  res.json({ id: refund_id! })
}
