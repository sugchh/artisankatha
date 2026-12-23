import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdditionalData, HttpTypes } from "@medusajs/framework/types"
import { POST as cancelFulfillment } from "@medusajs/medusa/api/admin/orders/[id]/fulfillments/[fulfillment_id]/cancel/route"

import { markParcel } from "../../../../../../../lib/parcel-marks"

// POST /admin/orders/:id/fulfillments/:fulfillment_id/cancel: Medusa's own route for Admin's cancel of
// a fulfilment, which cancels the courier too, behind Medusa's own middlewares on it, run while nothing
// else moves the order's parcel (ADR 0171).
export async function POST(
  req: AuthenticatedMedusaRequest<{ no_notification?: boolean } & AdditionalData>,
  res: MedusaResponse<HttpTypes.AdminOrderResponse>
) {
  await markParcel(req.scope, req.params.id!, () => cancelFulfillment(req, res))
}
