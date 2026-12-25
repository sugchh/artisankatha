import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"
import { hasGatewayPayment } from "../../../modules/checkout/gateway"
import { attemptEnding } from "../../../modules/checkout/reconcile"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type MarkReconciledInput = Readonly<{
  attempt_id: string
  /** The time that the run chose the visit by. */
  at: Date
  /** False when the visit's own work failed, such as a settle that threw: the visit then ends nothing. */
  may_end: boolean
}>

// The end of the job's visit (ADR 0138), read from the attempt as the visit left it: an active
// attempt whose deadline passed lapses, so its hold stops counting at once; an expired one is given
// up once its settle window has passed, or a day after its deadline when Razorpay holds no payment
// at all on its order, a read of Razorpay made only then. A visit whose work failed
// ends nothing, so a cash attempt whose settle threw is never given up beside an order that may
// exist. The visit's time is written either way, which the tiers count from. It is the time that the run
// chose the visit by, so an attempt whose window closes during a visit still has its last look to come
// (ADR 0210). Never undone: the visit happened, and a lapsed attempt a payment still reaches settles as
// a late one.
export const markReconciledStep = createStep(
  "mark-reconciled",
  async ({ attempt_id, at: chosen_at, may_end }: MarkReconciledInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const attempt = await checkout.retrievePaymentAttempt(attempt_id)
    const at = new Date(chosen_at)
    const decided = may_end ? attemptEnding(attempt, at) : null
    const ending =
      decided === "ask_razorpay"
        ? attemptEnding(attempt, at, await hasGatewayPayment(attempt))
        : decided
    const updated = await checkout.updatePaymentAttempts({
      id: attempt_id,
      ...ending,
      last_reconciled_at: at,
    })
    return new StepResponse<PaymentAttemptRow>(updated)
  }
)
