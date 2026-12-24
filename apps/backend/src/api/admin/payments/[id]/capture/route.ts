import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"
import { POST as capture } from "@medusajs/medusa/api/admin/payments/[id]/capture/route"

import { recordPayment } from "../../../../../lib/admin-payments"

// POST /admin/payments/:id/capture: Medusa's own route for Admin's Capture payment, behind Medusa's
// own middlewares on it, run while nothing else records a payment on the same order, and never on a
// cash payment whose parcel wasn't delivered, nor for a part of a payment (ADR 0171).
export async function POST(
  req: AuthenticatedMedusaRequest<HttpTypes.AdminCapturePayment, HttpTypes.SelectParams>,
  res: MedusaResponse<HttpTypes.AdminPaymentResponse>
) {
  const { amount } = req.validatedBody
  const payment = { entity: "payment", id: req.params.id!, asked: amount } as const
  await recordPayment(req.scope, payment, () => capture(req, res))
}
