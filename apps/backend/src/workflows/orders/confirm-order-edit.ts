import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  confirmOrderEditRequestWorkflow,
  releaseLockStep,
} from "@medusajs/medusa/core-flows"

import { EDIT_LOCK } from "./edit-lock"
import { refuseAnotherGstRateStep } from "./steps/refuse-another-gst-rate"
import { shareEditedDiscountsStep } from "./steps/share-edited-discounts"

// An edit confirmed (ADR 0173): each line's part of its discount worked out once more, then Medusa's
// own workflow, under one hold of the order's lock. So the order comes out right though the backend
// died after Medusa took a new number and before the store shared the discount. Nor does an edit that was
// open before the store looked at its GST move a piece to another rate: it is refused, and stays open.
export const confirmOrderEditWorkflow = createWorkflow(
  "confirm-order-edit",
  function (input: Readonly<{ order_id: string; confirmed_by?: string }>) {
    acquireLockStep({ key: input.order_id, ...EDIT_LOCK })
    shareEditedDiscountsStep(input)
    refuseAnotherGstRateStep(input)
    const preview = confirmOrderEditRequestWorkflow.runAsStep({ input })
    releaseLockStep({ key: input.order_id })
    return new WorkflowResponse(preview)
  }
)
