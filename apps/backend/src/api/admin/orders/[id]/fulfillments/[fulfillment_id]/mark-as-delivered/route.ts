import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"
import { POST as markAsDelivered } from "@medusajs/medusa/api/admin/orders/[id]/fulfillments/[fulfillment_id]/mark-as-delivered/route"

import { refuseUndelivered } from "../../../../../../../lib/not-delivered"
import { markParcel } from "../../../../../../../lib/parcel-marks"

// POST /admin/orders/:id/fulfillments/:fulfillment_id/mark-as-delivered: Medusa's own route for Admin's
// Mark as delivered, behind Medusa's own middlewares on it, run while nothing else moves the order's
// parcel (ADR 0171). Medusa refuses it once the courier's scan has delivered the parcel, and the store
// for a parcel that came back, or a cash order's that hasn't left (lib/not-delivered.ts).
export async function POST(
  req: AuthenticatedMedusaRequest<{ no_notification?: boolean }, HttpTypes.SelectParams>,
  res: MedusaResponse<HttpTypes.AdminOrderResponse>
) {
  const { id, fulfillment_id } = req.params
  await markParcel(req.scope, id!, async () => {
    await refuseUndelivered(req.scope, id!, fulfillment_id!)
    await markAsDelivered(req, res)
  })
}
