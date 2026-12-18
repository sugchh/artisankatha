import { WorkflowResponse, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import {
  ATTEMPT_LOCK_TIMEOUT_S,
  ATTEMPT_LOCK_TTL_S,
  attemptLockKey,
} from "../../modules/checkout/attempt"
import { refreshRefundStep, type RefreshRefundInput } from "./steps/refresh-refund"

// The job moves a pending refund on (ADR 0138): under the attempt's lock, Razorpay's refund is
// read again, and the attempt becomes `refunded` with the UTR or ARN, or `refund_failed` for the
// operator's refund-attempt, or stays pending for the next tier.

export type RefreshAttemptRefundInput = RefreshRefundInput

export const refreshAttemptRefundWorkflow = createWorkflow(
  "refresh-attempt-refund",
  function (input: RefreshAttemptRefundInput) {
    const key = transform({ input }, ({ input }) => attemptLockKey(input.attempt_id))
    acquireLockStep({ key, timeout: ATTEMPT_LOCK_TIMEOUT_S, ttl: ATTEMPT_LOCK_TTL_S })
    const attempt = refreshRefundStep(input)
    releaseLockStep({ key })
    return new WorkflowResponse(attempt)
  }
)
