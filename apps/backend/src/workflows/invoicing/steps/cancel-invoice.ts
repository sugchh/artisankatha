import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { INVOICING_MODULE } from "../../../modules/invoicing"
import type InvoicingModuleService from "../../../modules/invoicing/service"

export type CancelInvoiceInput = Readonly<{ order_id: string }>

// Marks an order's issued invoice `cancelled` (ADR 0144). It keeps its number, which the register
// counts among the documents issued, and its snapshot, which its PDF still prints, marked
// cancelled.
export const cancelInvoiceStep = createStep(
  "cancel-invoice",
  async ({ order_id }: CancelInvoiceInput, { container }) => {
    const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
    const [invoice] = await invoicing.listTaxDocuments({
      order_id,
      kind: "invoice",
      status: "issued",
    })
    if (!invoice) return new StepResponse(null, null)
    const cancelled = await invoicing.updateTaxDocuments({ id: invoice.id, status: "cancelled" })
    return new StepResponse(cancelled, invoice.id)
  },
  async (invoiceId, { container }) => {
    if (!invoiceId) return
    await container
      .resolve<InvoicingModuleService>(INVOICING_MODULE)
      .updateTaxDocuments({ id: invoiceId, status: "issued" })
  }
)
