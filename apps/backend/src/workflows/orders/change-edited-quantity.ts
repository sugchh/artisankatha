import type { OrderWorkflow } from "@medusajs/framework/types"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  orderEditUpdateItemQuantityWorkflow,
  previewOrderChangeStep,
  releaseLockStep,
} from "@medusajs/medusa/core-flows"

import { EDIT_LOCK } from "./edit-lock"
import { shareEditedDiscountsStep } from "./steps/share-edited-discounts"

// The number of a line's pieces in an open edit (ADR 0173): Medusa's own workflow, then the line's part
// of its discount, under one hold of the order's lock, and the order as the edit would leave it.
// Medusa's workflow runs as a step here, and skips its own lock under the one this holds.
export const changeEditedQuantityWorkflow = createWorkflow(
  "change-edited-quantity",
  function (input: OrderWorkflow.OrderEditUpdateItemQuantityWorkflowInput) {
    acquireLockStep({ key: input.order_id, ...EDIT_LOCK })
    orderEditUpdateItemQuantityWorkflow.runAsStep({ input })
    shareEditedDiscountsStep(input)
    const preview = previewOrderChangeStep(input.order_id)
    releaseLockStep({ key: input.order_id })
    return new WorkflowResponse(preview)
  }
)
