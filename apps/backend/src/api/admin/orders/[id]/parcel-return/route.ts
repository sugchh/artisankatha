import type { ParcelReturnDTO } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { receiveParcel } from "../../../../../lib/parcel-back"

// POST /admin/orders/:id/parcel-return: Order operations' Receive the parcel (ADR 0171). It opens
// Medusa's own return for the pieces of a parcel that the courier brought back, and answers its id, whose
// Receive items the widget then opens. What it refuses it says in words that Admin shows.
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse<ParcelReturnDTO>) {
  const return_id = await receiveParcel(req.scope, req.params.id!, req.auth_context.actor_id)
  res.json({ return_id })
}
