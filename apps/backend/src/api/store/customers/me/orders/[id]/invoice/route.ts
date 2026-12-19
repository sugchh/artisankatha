import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sendAccountInvoice } from "../../../../../../../lib/order-invoice"

// GET /store/customers/me/orders/:id/invoice: the GST invoice of an order the signed-in customer
// placed, as a PDF (ADR 0140, lib/order-invoice.ts). Medusa's own authenticate("customer") stands
// in front of every route under /store/customers/me, and the order is read with its customer, as
// the order's own route reads it (ADR 0101). Another customer's order, a draft, an id that names
// none and an order with no invoice yet answer 404 alike, so an id tells a caller nothing. Each
// customer's downloads are counted (api/store/middlewares.ts), since each one renders the PDF
// again.
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await sendAccountInvoice(req.scope, res, {
    id: req.params.id,
    customer_id: req.auth_context.actor_id,
  })
}
