import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type MarkFollowUpFailedInput = Readonly<{
  attempt_id: string
  /** When the job's run began. */
  at: Date
}>

// When the follow-up job last failed at something of the attempt's order, or at the email of its
// refund (ADR 0168). Never undone: the run happened.
export const markFollowUpFailedStep = createStep(
  "mark-follow-up-failed",
  async ({ attempt_id, at }: MarkFollowUpFailedInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const updated = await checkout.updatePaymentAttempts({
      id: attempt_id,
      follow_up_failed_at: at,
    })
    return new StepResponse<PaymentAttemptRow>(updated)
  }
)
