import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { refuseAnotherGstRate } from "../../../lib/edited-gst"

// An open edit that would move a piece to another GST rate refused (ADR 0173), once its discounts are
// shared. It only reads: what came before it in its workflow is undone by the workflow.
export const refuseAnotherGstRateStep = createStep(
  "refuse-another-gst-rate",
  async ({ order_id }: Readonly<{ order_id: string }>, { container }) => {
    await refuseAnotherGstRate(container, order_id)
    return new StepResponse(undefined)
  }
)
