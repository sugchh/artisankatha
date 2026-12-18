import {
  WorkflowResponse,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, emitEventStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import {
  ATTEMPT_LOCK_TIMEOUT_S,
  ATTEMPT_LOCK_TTL_S,
  CHECKOUT_EVENTS,
  attemptLockKey,
} from "../../modules/checkout/attempt"
import { refundWithGatewayStep, type RefundWithGatewayInput } from "./steps/refund-with-gateway"

// The refund of a payment the store can't honour (ADR 0138), after settle wrote its obligation:
// the one refund call under the attempt's receipt, what Razorpay answered, and the event the
// refund email follows once Razorpay holds the refund. A second run finds the refund by its
// receipt and refunds nothing twice. Settle runs this as a step under the attempt's lock it holds,
// where the lock steps below skip themselves; the job's second try at a refund Razorpay has no
// answer for, and the operator's refund-attempt, run it on their own, and then it takes the
// attempt's lock itself. Nothing is undone: an obligation once written is never forgotten.

export type RefundPaymentAttemptInput = RefundWithGatewayInput

export const refundPaymentAttemptWorkflow = createWorkflow(
  "refund-payment-attempt",
  function (input: RefundPaymentAttemptInput) {
    const key = transform({ input }, ({ input }) => attemptLockKey(input.attempt_id))
    acquireLockStep({ key, timeout: ATTEMPT_LOCK_TIMEOUT_S, ttl: ATTEMPT_LOCK_TTL_S })
    const refunded = refundWithGatewayStep(input)
    when("refund-taken", { refunded }, ({ refunded }) => refunded.taken).then(() => {
      emitEventStep({
        eventName: CHECKOUT_EVENTS.refunded_unavailable,
        data: { id: input.attempt_id },
      })
    })
    releaseLockStep({ key })

    return new WorkflowResponse(transform({ refunded }, ({ refunded }) => refunded.attempt))
  }
)
