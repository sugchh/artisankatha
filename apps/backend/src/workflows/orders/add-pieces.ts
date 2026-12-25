import type { OrderWorkflow } from "@medusajs/framework/types"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  orderEditAddNewItemWorkflow,
  previewOrderChangeStep,
  releaseLockStep,
} from "@medusajs/medusa/core-flows"

import { EDIT_LOCK } from "./edit-lock"
import { refuseOverCashLimitStep } from "./steps/refuse-over-cash-limit"
import { settleAddedPiecesStep } from "./steps/settle-added-pieces"

// Another piece added to an open edit (ADR 0208): Medusa's own workflow, then the store's look at what it
// added and at what a cash order would come to, under one hold of the order's lock. A piece that can't go
// in is refused, and Medusa's own steps undo what they wrote of it. Medusa's workflow runs as a step here,
// and skips its own lock.
export const addPiecesWorkflow = createWorkflow(
  "add-pieces",
  function (input: OrderWorkflow.OrderEditAddNewItemWorkflowInput) {
    acquireLockStep({ key: input.order_id, ...EDIT_LOCK })
    orderEditAddNewItemWorkflow.runAsStep({ input })
    settleAddedPiecesStep(input)
    refuseOverCashLimitStep(input)
    const preview = previewOrderChangeStep(input.order_id)
    releaseLockStep({ key: input.order_id })
    return new WorkflowResponse(preview)
  }
)
