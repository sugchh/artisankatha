import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { OrderWorkflow } from "@medusajs/framework/types"

import { addPiecesWorkflow } from "../../../../../workflows/orders/add-pieces"

/** What Edit order sends of the pieces it adds, once Medusa's own middlewares have checked it. */
type AddedPieces = Pick<OrderWorkflow.OrderEditAddNewItemWorkflowInput, "items">

// POST /admin/order-edits/:id/items, in place of Medusa's own route of this address (ADR 0208): another
// piece in an open edit. Medusa's middlewares still run before it, and its own workflow adds the piece. It
// answers as Medusa's does: the order as the edit would leave it. Every price of the store includes GST (ADR
// 0117), one that comes with the piece too, which Medusa knows only of a piece that the shop has a price for.
export async function POST(req: AuthenticatedMedusaRequest<AddedPieces>, res: MedusaResponse) {
  const items = (req.validatedBody.items ?? []).map((item) => ({ ...item, is_tax_inclusive: true }))
  const { result } = await addPiecesWorkflow(req.scope).run({
    input: { order_id: req.params.id!, items },
  })
  res.json({ order_preview: result })
}
