import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"
import { POST as checkStatus } from "@medusajs/medusa/api/admin/orders/[id]/payment-sessions/authorize/route"

import { recordPayment } from "../../../../../../lib/admin-payments"

// POST /admin/orders/:id/payment-sessions/authorize: Medusa's own route for Admin's Check status,
// which asks Razorpay for a payment and records what it finds, behind Medusa's own middlewares on it,
// run while nothing else records a payment on the same order (ADR 0192).
export async function POST(
  req: AuthenticatedMedusaRequest<HttpTypes.AdminAuthorizeOrderPaymentSession>,
  res: MedusaResponse<HttpTypes.AdminAuthorizeOrderPaymentSessionResponse>
) {
  const order = { entity: "order", id: req.params.id! } as const
  await recordPayment(req.scope, order, () => checkStatus(req, res))
}
