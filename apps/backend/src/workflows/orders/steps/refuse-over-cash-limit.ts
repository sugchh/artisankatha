import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { refuseOverCashLimit } from "../../../lib/edited-cash"

// An open edit that would take a cash order past the limit refused (ADR 0208). It only reads: what came
// before it in its workflow is undone by the workflow. It comes after the looks at the GST, whose advice
// covers it too.
export const refuseOverCashLimitStep = createStep(
  "refuse-over-cash-limit",
  async ({ order_id }: Readonly<{ order_id: string }>, { container }) => {
    await refuseOverCashLimit(container, order_id)
    return new StepResponse(undefined)
  }
)
