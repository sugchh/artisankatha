import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { OrderWorkflow } from "@medusajs/framework/types"

import { changeEditedQuantityWorkflow } from "../../../../../../../workflows/orders/change-edited-quantity"

/** What Edit order sends of a line, once Medusa's own middlewares have checked it. */
type EditedItem = Omit<
  OrderWorkflow.OrderEditUpdateItemQuantityWorkflowInput["items"][number],
  "id"
>

// POST /admin/order-edits/:id/items/item/:item_id, in place of Medusa's own route of this address
// (ADR 0173): the number of a line's pieces in an open edit, which left the whole line's discount on
// the pieces that stay. Medusa's middlewares still run before it, and its own workflow makes the
// change. It answers as Medusa's does: the order as the edit would leave it.
export async function POST(req: AuthenticatedMedusaRequest<EditedItem>, res: MedusaResponse) {
  const item = { ...req.validatedBody, id: req.params.item_id! }
  const { result } = await changeEditedQuantityWorkflow(req.scope).run({
    input: { order_id: req.params.id!, items: [item] },
  })
  res.json({ order_preview: result })
}
