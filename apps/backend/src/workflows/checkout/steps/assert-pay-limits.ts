import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { refusePastLimits, type PayPress } from "../../../lib/pay-limits"

// The limits on one account (ADR 0195), asked for a new attempt alone and under its locks
// (`payLockKeys`), before anything is held, charged or asked of Razorpay. The day's limits are the
// longer ones, so they come before the hold allowance's hour, whose words say to wait a few minutes. A
// read and a rule: nothing to undo.
export const assertPayLimitsStep = createStep(
  "assert-pay-limits",
  async (press: PayPress, { container }) => {
    await refusePastLimits(container, press)
    return new StepResponse(undefined)
  }
)
