import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../modules/invoicing"
import { printableInvoice, readOrderInvoices } from "../modules/invoicing/document"
import { sendDocumentPdf } from "../modules/invoicing/pdf"
import type InvoicingModuleService from "../modules/invoicing/service"

// An order's GST invoice as its buyer downloads it: a PDF rendered from the invoice's snapshot on
// each request and never stored (ADR 0140). The account's download names the order with its
// customer, and the order link's names the order its token names (ADR 0145). Either way an order
// that isn't there, a draft, and an order with no invoice yet answer 404 alike, so the caller
// learns nothing from the difference.

/** Sends the invoice of the signed-in customer's order the id names, or answers 404. */
export function sendAccountInvoice(
  scope: MedusaContainer,
  res: MedusaResponse,
  filters: Readonly<{ id: string; customer_id: string }>
): Promise<void> {
  return sendInvoice(scope, res, filters)
}

/** Sends the invoice of the order an order link's token names, or answers 404. */
export function sendLinkedInvoice(
  scope: MedusaContainer,
  res: MedusaResponse,
  orderId: string
): Promise<void> {
  return sendInvoice(scope, res, { id: orderId })
}

async function sendInvoice(
  scope: MedusaContainer,
  res: MedusaResponse,
  filters: Readonly<{ id: string; customer_id?: string }>
): Promise<void> {
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id"],
    filters: { ...filters, is_draft_order: false },
  })
  const order = data[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found")
  const invoicing = scope.resolve<InvoicingModuleService>(INVOICING_MODULE)
  const [invoice] = await readOrderInvoices(invoicing, [order.id])
  if (!invoice) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found")
  await sendDocumentPdf(res, { kind: "invoice", invoice: printableInvoice(invoice) }, "attachment")
}
