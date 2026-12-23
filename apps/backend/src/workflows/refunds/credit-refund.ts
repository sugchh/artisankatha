import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import { creditRefundStep, type CreditRefundInput } from "./steps/credit-refund"

// Takes a refund off an order's total whose transaction is written, where the run that wrote it
// stopped before this (ADR 0170).
export const creditRefundWorkflow = createWorkflow(
  "credit-refund",
  function (input: CreditRefundInput) {
    return new WorkflowResponse(creditRefundStep(input))
  }
)
