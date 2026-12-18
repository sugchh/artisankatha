import { OrderDocumentKind } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../../../../../../modules/invoicing"
import { printableInvoice, readOrderInvoices } from "../../../../../../modules/invoicing/document"
import { sendInvoicePdf } from "../../../../../../modules/invoicing/pdf"
import type InvoicingModuleService from "../../../../../../modules/invoicing/service"

// GET /admin/orders/:id/documents/:kind, the Order operations widget's download (ADR 0141): the PDF
// of an order's tax document, rendered from its snapshot on each request and never stored (ADR
// 0140), shown in the browser for the operator to print and pack. Medusa asks for a signed-in Admin
// user before it runs. The kind is read against the shared `OrderDocumentKind`, and a kind outside
// it answers 400. An order has one invoice. Credit notes come with slice 67, so until then an
// order has none to serve, and `credit_note` answers 404 as an invoice not issued yet does. The
// label is not a document of the store's: the widget links to the fulfilment's own.

const DOCUMENT_NAMES = { invoice: "invoice", credit_note: "credit note" } as const

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const orderId = req.params.id!
  const kind = OrderDocumentKind.safeParse(req.params.kind)
  if (!kind.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `An order's documents are its invoice and its credit notes, not "${req.params.kind}"`
    )
  }
  const [invoice] =
    kind.data === "invoice"
      ? await readOrderInvoices(req.scope.resolve<InvoicingModuleService>(INVOICING_MODULE), [
          orderId,
        ])
      : []
  if (!invoice) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order ${orderId} has no ${DOCUMENT_NAMES[kind.data]}`
    )
  }
  await sendInvoicePdf(res, printableInvoice(invoice), "inline")
}
