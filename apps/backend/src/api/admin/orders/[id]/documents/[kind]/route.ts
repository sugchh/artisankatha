import { OrderDocumentKind, type OrderDocumentQueryInput } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../../../../../../modules/invoicing"
import { readOrderDocument, readPrintable } from "../../../../../../modules/invoicing/document"
import { sendDocumentPdf } from "../../../../../../modules/invoicing/pdf"
import type InvoicingModuleService from "../../../../../../modules/invoicing/service"

// GET /admin/orders/:id/documents/:kind?number=, the Order operations widget's download (ADR 0141,
// ADR 0144): the PDF of an order's tax document, rendered from its snapshot on each request and
// never stored (ADR 0140), shown in the browser for the operator to print and pack. Medusa asks for
// a signed-in Admin user before it runs. The kind is read against the shared `OrderDocumentKind`,
// and a kind outside it answers 400. The middleware has read the query against the shared
// `OrderDocumentQuery`. An order has one invoice and may have several credit notes: `number` names
// one, and without it the latest of the kind by its date is served. The label is not a document of
// the store's: the widget links to the fulfilment's own.

const DOCUMENT_NAMES = { invoice: "invoice", credit_note: "credit note" } as const

export async function GET(
  req: AuthenticatedMedusaRequest<unknown, OrderDocumentQueryInput>,
  res: MedusaResponse
) {
  const orderId = req.params.id!
  const kind = OrderDocumentKind.safeParse(req.params.kind)
  if (!kind.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `An order's documents are its invoice and its credit notes, not "${req.params.kind}"`
    )
  }
  const invoicing = req.scope.resolve<InvoicingModuleService>(INVOICING_MODULE)
  const { number } = req.validatedQuery
  const row = await readOrderDocument(invoicing, orderId, kind.data, number)
  if (!row) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order ${orderId} has no ${DOCUMENT_NAMES[kind.data]}${number ? ` ${number}` : ""}`
    )
  }
  await sendDocumentPdf(res, await readPrintable(invoicing, row), "inline")
}
