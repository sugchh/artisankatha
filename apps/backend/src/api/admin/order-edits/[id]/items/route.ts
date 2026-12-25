import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { OrderWorkflow } from "@medusajs/framework/types"

import { addPiecesWorkflow } from "../../../../../workflows/orders/add-pieces"

/** What Edit order sends of the pieces it adds, once Medusa's own middlewares have checked it. */
type AddedPieces = Pick<OrderWorkflow.OrderEditAddNewItemWorkflowInput, "items">

// POST /admin/order-edits/:id/items, in place of Medusa's own route of this address (ADR 0208): another
// piece in an open edit. Medusa's middlewares still run before it, and its own workflow adds the piece. It
// answers as Medusa's does: the order as the edit would leave it.
export async function POST(req: AuthenticatedMedusaRequest<AddedPieces>, res: MedusaResponse) {
  const { result } = await addPiecesWorkflow(req.scope).run({
    input: { ...req.validatedBody, order_id: req.params.id! },
  })
  res.json({ order_preview: result })
}
