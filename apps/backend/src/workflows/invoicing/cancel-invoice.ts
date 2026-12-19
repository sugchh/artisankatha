import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import { cancelInvoiceStep, type CancelInvoiceInput } from "./steps/cancel-invoice"

// Cancels the invoice of an order cancelled before its goods left, in the invoice's own IST month
// (ADR 0144), through cancelInvoiceStep alone, which only the invoice-credit-note subscriber's rule
// runs (src/lib/tax-corrections.ts).
export const cancelInvoiceWorkflow = createWorkflow(
  "cancel-invoice",
  function (input: CancelInvoiceInput) {
    return new WorkflowResponse(cancelInvoiceStep(input))
  }
)
