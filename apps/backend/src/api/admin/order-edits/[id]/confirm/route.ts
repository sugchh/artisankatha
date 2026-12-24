import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { confirmOrderEditWorkflow } from "../../../../../workflows/orders/confirm-order-edit"

// POST /admin/order-edits/:id/confirm, in place of Medusa's own route of this address (ADR 0194): an
// edit's discounts are shared once more under the lock that the confirm holds. Medusa's middlewares
// still run before it, its own workflow confirms the edit, and the answer is the same.
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { result } = await confirmOrderEditWorkflow(req.scope).run({
    input: { order_id: req.params.id!, confirmed_by: req.auth_context.actor_id },
  })
  res.json({ order_preview: result })
}
