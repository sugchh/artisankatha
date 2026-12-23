import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"
import { POST as markAsDelivered } from "@medusajs/medusa/api/admin/orders/[id]/fulfillments/[fulfillment_id]/mark-as-delivered/route"

import { markParcel } from "../../../../../../../lib/parcel-marks"

// POST /admin/orders/:id/fulfillments/:fulfillment_id/mark-as-delivered: Medusa's own route for Admin's
// Mark as delivered, behind Medusa's own middlewares on it, run while nothing else moves the order's
// parcel (ADR 0171). Medusa refuses it once the courier's scan has delivered the parcel.
export async function POST(
  req: AuthenticatedMedusaRequest<{ no_notification?: boolean }, HttpTypes.SelectParams>,
  res: MedusaResponse<HttpTypes.AdminOrderResponse>
) {
  await markParcel(req.scope, req.params.id!, () => markAsDelivered(req, res))
}
