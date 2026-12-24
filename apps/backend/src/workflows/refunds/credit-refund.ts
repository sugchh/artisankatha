import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import { creditRefundStep, type CreditRefundInput } from "./steps/credit-refund"
import { recountOrderStep } from "./steps/recount-order"

// Takes a refund off an order's total whose transaction is written, where the run that wrote it
// stopped before this (ADR 0170).
export const creditRefundWorkflow = createWorkflow(
  "credit-refund",
  function (input: CreditRefundInput) {
    const change = creditRefundStep(input)
    recountOrderStep(input)
    return new WorkflowResponse(change)
  }
)
