import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { OrderWorkflow } from "@medusajs/framework/types"

import { changeAddedPieceWorkflow } from "../../../../../../workflows/orders/change-added-piece"

/** What Edit order sends of a piece that it added, once Medusa's own middlewares have checked it. */
type ChangedPiece = OrderWorkflow.UpdateOrderEditAddNewItemWorkflowInput["data"]

// POST /admin/order-edits/:id/items/:action_id, in place of Medusa's own route of this address (ADR 0208):
// the number or the price of a piece that the open edit adds. Medusa's middlewares still run before it, its
// own workflow makes the change, and the answer is the same. Medusa's DELETE of this address, which takes
// the piece out of the edit again, stands beside it.
export async function POST(req: AuthenticatedMedusaRequest<ChangedPiece>, res: MedusaResponse) {
  const { id, action_id } = req.params
  const { result } = await changeAddedPieceWorkflow(req.scope).run({
    input: { order_id: id!, action_id: action_id!, data: { ...req.validatedBody } },
  })
  res.json({ order_preview: result })
}
