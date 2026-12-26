import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  confirmOrderEditRequestWorkflow,
  releaseLockStep,
} from "@medusajs/medusa/core-flows"

import { EDIT_LOCK } from "./edit-lock"
import { settleAddedPiecesStep } from "./steps/settle-added-pieces"
import { refuseAnotherGstRateStep } from "./steps/refuse-another-gst-rate"
import { refuseOverCashLimitStep } from "./steps/refuse-over-cash-limit"
import { settleShelfStep } from "./steps/settle-shelf"
import { shareEditedDiscountsStep } from "./steps/share-edited-discounts"

// An edit confirmed (ADR 0194): each line's part of its discount worked out once more, then Medusa's
// own workflow, under one hold of the order's lock. So the order comes out right though the backend
// died after Medusa took a new number and before the store shared the discount. Nor does an edit that was
// open before the store looked at its GST move a piece to another rate: it is refused, and stays open.
// So is one that would take a cash order past the limit (ADR 0208), as Admin's own undo of a lower number
// can leave it: that is Medusa's, with no such look.
// And Medusa reserves the whole new number of a line, the pieces that its parcel has too: only what is left
// to send stays reserved (ADR 0192). An edit stands though that fails, and the parcel's next scan does it.
export const confirmOrderEditWorkflow = createWorkflow(
  "confirm-order-edit",
  function (input: Readonly<{ order_id: string; confirmed_by?: string }>) {
    acquireLockStep({ key: input.order_id, ...EDIT_LOCK })
    shareEditedDiscountsStep(input)
    refuseAnotherGstRateStep(input)
    settleAddedPiecesStep(input)
    refuseOverCashLimitStep(input)
    settleShelfStep(input).config({ name: "settle-shelf-before" })
    const preview = confirmOrderEditRequestWorkflow.runAsStep({ input })
    settleShelfStep(input).config({ continueOnPermanentFailure: true })
    releaseLockStep({ key: input.order_id })
    return new WorkflowResponse(preview)
  }
)
