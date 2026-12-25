import type { OrderViewDTO } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { confirmationOf } from "../../../../../../lib/confirmation"
import { readOrderView } from "../../../../../../lib/order-view"

// GET /store/customers/me/orders/:id: an order the signed-in customer placed, as its page shows it
// (ADR 0101). Medusa's own authenticate("customer") stands in front of every route under
// /store/customers/me, so a request without a customer's token answers 401 before this runs.
// Another customer's order and an id that names none answer 404 alike, so an id tells a caller
// nothing. The page opens with where the order's confirmation is (ADR 0193), which this route adds.
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<OrderViewDTO>) {
  const { id } = req.params
  const view = await readOrderView(req.scope, { id, customer_id: req.auth_context.actor_id })
  if (!view)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order with id: ${id} was not found`)
  res.json({ ...view, ...(await confirmationOf(req.scope, id, view)) })
}
