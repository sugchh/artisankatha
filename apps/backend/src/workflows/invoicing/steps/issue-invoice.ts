import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { workUnderLock } from "../../../lib/locks"
import { INVOICING_MODULE } from "../../../modules/invoicing"
import { readOrderCreditNotes, readOrderInvoices } from "../../../modules/invoicing/document"
import {
  TAX_DOCUMENT_SERIES,
  orderTaxLock,
  withNextNumber,
} from "../../../modules/invoicing/numbering"
import type InvoicingModuleService from "../../../modules/invoicing/service"
import { invoiceSnapshot } from "../../../modules/invoicing/snapshot"
import { readInvoiceSource } from "../../../modules/invoicing/source"

export type IssueInvoiceInput = {
  order_id: string
  /** The issued invoice that no longer says what the order comes to, to cancel for a new one. */
  replaces?: string | null
}

// Issues an order's invoice (ADR 0140): the snapshot of the order, then the next number of the
// series AK and the year, under its lock (withNextNumber). An order has one invoice that stands: a
// second run, or a resume of the workflow that ran it, answers the one it has and takes no second
// number. Create shipment names the invoice that an edit before the parcel outgrew, and it is then
// cancelled, which keeps its number, before the new one is issued (ADR 0171). A run that stopped
// between the two leaves none that stands, and the next issues it. A cancelled or a draft order is
// never invoiced (readInvoiceSource). Nothing is compensated: an issued number is never taken back,
// and a later step's failure leaves the invoice for the next run to find.
export const issueInvoiceStep = createStep(
  "issue-invoice",
  async ({ order_id, replaces = null }: IssueInvoiceInput, { container }) => {
    const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
    const standing = async () => {
      const [invoice] = await readOrderInvoices(invoicing, [order_id])
      return invoice?.status === "issued" && invoice.id !== replaces ? invoice : undefined
    }

    const existing = await standing()
    if (existing) return new StepResponse(existing)

    const snapshot = invoiceSnapshot(
      await readInvoiceSource(container.resolve(ContainerRegistrationKeys.QUERY), order_id)
    )
    const series = TAX_DOCUMENT_SERIES.invoice
    const issue = () =>
      withNextNumber(
        { invoicing, locking: container.resolve(Modules.LOCKING), series },
        async (next) => {
          const issued = await standing()
          if (issued) return issued
          if (replaces) await invoicing.updateTaxDocuments({ id: replaces, status: "cancelled" })
          return invoicing.createTaxDocuments({
            kind: "invoice",
            series,
            ...next,
            order_id,
            status: "issued",
            ...snapshot,
          })
        }
      )
    if (!replaces) return new StepResponse(await issue())

    const work = { name: "a new invoice", ids: { order_id } }
    const issued = await workUnderLock(
      container,
      orderTaxLock(order_id),
      work,
      undefined,
      async () => {
        // A refund that came since the invoice was read may have had its note: a cancelled invoice
        // that a note answers would take its tax back twice (ADR 0144).
        if ((await readOrderCreditNotes(invoicing, [order_id])).length > 0) {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            "The order's tax documents changed just now. Reload the page and press again."
          )
        }
        return issue()
      }
    )
    return new StepResponse(issued)
  }
)
