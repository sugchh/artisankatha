import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import { issueInvoiceStep, type IssueInvoiceInput } from "./steps/issue-invoice"

// Issues an order's GST invoice (ADR 0140) through issueInvoiceStep alone. The operator's script
// runs this workflow, and Create shipment composes the step from slice 65.
export const issueInvoiceWorkflow = createWorkflow(
  "issue-invoice",
  function (input: IssueInvoiceInput) {
    return new WorkflowResponse(issueInvoiceStep(input))
  }
)
