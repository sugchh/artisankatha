import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdditionalData, HttpTypes } from "@medusajs/framework/types"
import { POST as cancelFulfillment } from "@medusajs/medusa/api/admin/orders/[id]/fulfillments/[fulfillment_id]/cancel/route"

import { cancelParcel } from "../../../../../../../lib/courier-booking"
import { markParcel } from "../../../../../../../lib/parcel-marks"

// POST /admin/orders/:id/fulfillments/:fulfillment_id/cancel: Medusa's own route for Admin's cancel of
// a fulfilment, which cancels the courier too, behind Medusa's own middlewares on it, run while nothing
// else moves the order's parcel. The store puts its pieces back, and a cancel that stopped halfway is
// finished by the next press (ADR 0192).
export async function POST(
  req: AuthenticatedMedusaRequest<{ no_notification?: boolean } & AdditionalData>,
  res: MedusaResponse<HttpTypes.AdminOrderResponse>
) {
  const { scope, params } = req
  const [orderId, parcel] = [params.id!, params.fulfillment_id!]
  await markParcel(scope, orderId, () =>
    cancelParcel(scope, orderId, parcel, (without) => {
      req.scope = without
      return cancelFulfillment(req, res)
    })
  )
}
