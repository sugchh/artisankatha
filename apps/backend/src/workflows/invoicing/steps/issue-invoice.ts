import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { INVOICING_MODULE } from "../../../modules/invoicing"
import { readOrderInvoices } from "../../../modules/invoicing/document"
import { TAX_DOCUMENT_SERIES, withNextNumber } from "../../../modules/invoicing/numbering"
import type InvoicingModuleService from "../../../modules/invoicing/service"
import { invoiceSnapshot } from "../../../modules/invoicing/snapshot"
import { readInvoiceSource } from "../../../modules/invoicing/source"

export type IssueInvoiceInput = { order_id: string }

// Issues an order's invoice (ADR 0140): the snapshot of the order, then the next number of the
// series AK and the year, under its lock (withNextNumber). An order has one invoice: a second run,
// or a resume of the workflow that ran it, answers the one it has and takes no second number. A
// cancelled or a draft order is never invoiced (readInvoiceSource). Nothing is compensated: an
// issued number is never taken back, and a later step's failure leaves the invoice for the next run
// to find.
export const issueInvoiceStep = createStep(
  "issue-invoice",
  async ({ order_id }: IssueInvoiceInput, { container }) => {
    const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
    const invoiceOf = async () => (await readOrderInvoices(invoicing, [order_id]))[0]

    const existing = await invoiceOf()
    if (existing) return new StepResponse(existing)

    const snapshot = invoiceSnapshot(
      await readInvoiceSource(container.resolve(ContainerRegistrationKeys.QUERY), order_id)
    )
    const series = TAX_DOCUMENT_SERIES.invoice
    const issued = await withNextNumber(
      { invoicing, locking: container.resolve(Modules.LOCKING), series },
      async (next) =>
        (await invoiceOf()) ??
        invoicing.createTaxDocuments({
          kind: "invoice",
          series,
          ...next,
          order_id,
          status: "issued",
          ...snapshot,
        })
    )
    return new StepResponse(issued)
  }
)
