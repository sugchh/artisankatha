import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { OrderWorkflow } from "@medusajs/framework/types"
import { orderEditUpdateItemQuantityWorkflow } from "@medusajs/medusa/core-flows"

import { shareEditedDiscounts } from "../../../../../../../lib/edited-discounts"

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
  const order_id = req.params.id!
  const item = { ...req.validatedBody, id: req.params.item_id! }
  await orderEditUpdateItemQuantityWorkflow(req.scope).run({ input: { order_id, items: [item] } })
  res.json({ order_preview: await shareEditedDiscounts(req.scope, order_id) })
}
