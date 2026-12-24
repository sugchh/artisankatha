import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdditionalData, HttpTypes } from "@medusajs/framework/types"
import { POST as markAsShipped } from "@medusajs/medusa/api/admin/orders/[id]/fulfillments/[fulfillment_id]/shipments/route"

import { goOnWithParcel } from "../../../../../../../lib/courier-booking"
import { labelsOf, labelsShipped, markParcel } from "../../../../../../../lib/parcel-marks"

// POST /admin/orders/:id/fulfillments/:fulfillment_id/shipments: Medusa's own route for Admin's Mark as
// shipped, behind Medusa's own middlewares on it, run while nothing else moves the order's parcel. The
// parcel keeps its own tracking page and label where the form sends none (ADR 0171).
export async function POST(
  req: AuthenticatedMedusaRequest<
    HttpTypes.AdminCreateOrderShipment & AdditionalData,
    HttpTypes.SelectParams
  >,
  res: MedusaResponse<HttpTypes.AdminOrderResponse>
) {
  const { scope, params } = req
  await markParcel(scope, params.id!, async () => {
    const own = await labelsOf(scope, params.fulfillment_id!)
    req.validatedBody.labels = labelsShipped(req.validatedBody.labels ?? [], own)
    req.scope = await goOnWithParcel(scope, params.id!)
    await markAsShipped(req, res)
  })
}
