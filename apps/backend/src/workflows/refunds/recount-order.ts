import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import { recountOrderStep } from "./steps/recount-order"

// Has an order's summary, which Admin goes by, say what the order comes to and holds (ADR 0191).
export const recountOrderWorkflow = createWorkflow(
  "recount-order",
  function (input: Readonly<{ order_id: string }>) {
    return new WorkflowResponse(recountOrderStep(input))
  }
)
