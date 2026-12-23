import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"
import { POST as markAsPaid } from "@medusajs/medusa/api/admin/payment-collections/[id]/mark-as-paid/route"

import { recordPayment } from "../../../../../lib/admin-payments"

// POST /admin/payment-collections/:id/mark-as-paid: Medusa's own route for Admin's Mark as paid,
// behind Medusa's own middlewares on it, run while nothing else records a payment on the same order
// (ADR 0171): two presses at once made two payments of the same money. A cash order whose parcel
// wasn't delivered is refused.
export async function POST(
  req: AuthenticatedMedusaRequest<
    HttpTypes.AdminMarkPaymentCollectionAsPaid,
    HttpTypes.AdminGetPaymentCollectionParams
  >,
  res: MedusaResponse<HttpTypes.AdminPaymentCollectionResponse>
) {
  const collection = { entity: "payment_collection", id: req.params.id! } as const
  await recordPayment(req.scope, collection, () => markAsPaid(req, res))
}
