import type { OrderWorkflow } from "@medusajs/framework/types"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  previewOrderChangeStep,
  releaseLockStep,
  updateOrderEditAddItemWorkflow,
} from "@medusajs/medusa/core-flows"

import { EDIT_LOCK } from "./edit-lock"
import { refuseOverCashLimitStep } from "./steps/refuse-over-cash-limit"
import { settleAddedPiecesStep } from "./steps/settle-added-pieces"

// The number or the price of a piece that an open edit adds (ADR 0208): Medusa's own workflow, then the
// same two looks as when it was added, under one hold of the order's lock. A price that lifts the piece to
// a GST rate too high for the order is refused, and so is what takes a cash order past the limit: Medusa's
// own steps undo its write.
export const changeAddedPieceWorkflow = createWorkflow(
  "change-added-piece",
  function (input: OrderWorkflow.UpdateOrderEditAddNewItemWorkflowInput) {
    acquireLockStep({ key: input.order_id, ...EDIT_LOCK })
    updateOrderEditAddItemWorkflow.runAsStep({ input })
    settleAddedPiecesStep(input)
    refuseOverCashLimitStep(input)
    const preview = previewOrderChangeStep(input.order_id)
    releaseLockStep({ key: input.order_id })
    return new WorkflowResponse(preview)
  }
)
