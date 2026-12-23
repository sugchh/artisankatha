import type { CreditNoteReason } from "@artisankatha/shared"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { INVOICING_MODULE } from "../../../modules/invoicing"
import { creditNoteSnapshot, type CreditRequest } from "../../../modules/invoicing/credit-note"
import {
  earlierCreditNote,
  invoiceParties,
  printableInvoice,
  readOrderCreditNotes,
  readOrderInvoices,
  type TaxDocumentRow,
} from "../../../modules/invoicing/document"
import { TAX_DOCUMENT_SERIES, withNextNumber } from "../../../modules/invoicing/numbering"
import type InvoicingModuleService from "../../../modules/invoicing/service"

export type IssueCreditNoteInput = Readonly<{
  order_id: string
  /** The refund or the return the note answers, or the cancelled order: one note each, ever. */
  ref: string
  reason: CreditNoteReason
  request: CreditRequest
}>

/** The note that answers the reference, and whether this run issued it; none when nothing was left to credit. */
export type IssuedCreditNoteResult = Readonly<{ note: TaxDocumentRow | null; issued: boolean }>

// Issues a credit note against an order's issued invoice (ADR 0144). Everything runs inside the
// AKCN lock (withNextNumber), so a note answering the same reference is found rather than issued
// twice, and two notes of one year never take the same paise. The partial unique index on
// `refund_ref` is the backstop. Nothing is compensated: an issued number is never taken back.
export const issueCreditNoteStep = createStep(
  "issue-credit-note",
  async ({ order_id, ref, reason, request }: IssueCreditNoteInput, { container }) => {
    const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
    const series = TAX_DOCUMENT_SERIES.credit_note
    const result = await withNextNumber(
      { invoicing, locking: container.resolve(Modules.LOCKING), series },
      async (next): Promise<IssuedCreditNoteResult> => {
        const [answering] = await invoicing.listTaxDocuments(
          { kind: "credit_note", refund_ref: ref },
          { withDeleted: true }
        )
        if (answering) return { note: answering, issued: false }
        const [invoice] = await readOrderInvoices(invoicing, [order_id])
        if (invoice?.status !== "issued") {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            `Order ${order_id} has no issued invoice for a credit note to correct`
          )
        }
        const printable = printableInvoice(invoice)
        const earlier = await readOrderCreditNotes(invoicing, [order_id])
        const snapshot = creditNoteSnapshot(printable, earlier.map(earlierCreditNote), request)
        if (!snapshot) return { note: null, issued: false }
        const note = await invoicing.createTaxDocuments({
          kind: "credit_note",
          series,
          ...next,
          order_id,
          invoice_id: invoice.id,
          reason,
          refund_ref: ref,
          status: "issued",
          ...invoiceParties(printable),
          ...snapshot,
        })
        return { note, issued: true }
      }
    )
    return new StepResponse(result)
  }
)
