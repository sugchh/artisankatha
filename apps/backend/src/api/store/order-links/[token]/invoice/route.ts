import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { now } from "../../../../../lib/clock"
import { sendLinkedInvoice } from "../../../../../lib/order-invoice"
import { verifyOrderToken } from "../../../../../lib/order-link"

// GET /store/order-links/:token/invoice: the GST invoice of the order an order email's link names,
// as a PDF, to whoever holds the link (ADR 0145, lib/order-invoice.ts). A forged or expired token,
// an order that is gone and an order with no invoice yet answer 404 alike. Each order's downloads
// are counted (api/store/middlewares.ts), since each one renders the PDF again.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const token = verifyOrderToken(req.params.token, now())
  if (!token) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found")
  await sendLinkedInvoice(req.scope, res, token.order_id)
}
