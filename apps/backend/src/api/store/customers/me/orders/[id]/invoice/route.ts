import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../../../../../../../modules/invoicing"
import {
  documentFileName,
  printableInvoice,
  readOrderInvoices,
} from "../../../../../../../modules/invoicing/document"
import { renderInvoicePdf } from "../../../../../../../modules/invoicing/pdf"
import type InvoicingModuleService from "../../../../../../../modules/invoicing/service"

// GET /store/customers/me/orders/:id/invoice: the GST invoice of an order the signed-in customer
// placed, as a PDF rendered from the invoice's snapshot on each request and never stored (ADR
// 0140). Medusa's own authenticate("customer") stands in front of every route under
// /store/customers/me, and the order is read with its customer, as the order's own route reads it
// (ADR 0101). Another customer's order, a draft, an id that names none and an order with no invoice
// yet answer 404 alike, so an id tells a caller nothing. Each customer's downloads are counted
// (api/store/middlewares.ts), since each one renders the PDF again.
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id"],
    filters: { id: req.params.id, customer_id: req.auth_context.actor_id, is_draft_order: false },
  })
  const order = data[0]
  const [invoice] = order
    ? await readOrderInvoices(req.scope.resolve<InvoicingModuleService>(INVOICING_MODULE), [
        order.id,
      ])
    : []
  if (!invoice) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found")
  const pdf = await renderInvoicePdf(printableInvoice(invoice))
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `attachment; filename="${documentFileName(invoice.number)}"`)
  res.setHeader("Cache-Control", "private, no-store")
  res.send(pdf)
}
