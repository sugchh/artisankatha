import { WorkflowResponse, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import {
  ATTEMPT_LOCK_TIMEOUT_S,
  ATTEMPT_LOCK_TTL_S,
  attemptLockKey,
} from "../../modules/checkout/attempt"
import { markReconciledStep, type MarkReconciledInput } from "./steps/mark-reconciled"

// The end of the job's visit to one attempt (ADR 0138), under the attempt's lock, so a confirm
// that comes meanwhile waits for it: the attempt lapses, is given up or stays as it is, and its
// `last_reconciled_at` becomes the time that the run chose the visit by.

export type MarkAttemptReconciledInput = MarkReconciledInput

export const markAttemptReconciledWorkflow = createWorkflow(
  "mark-attempt-reconciled",
  function (input: MarkAttemptReconciledInput) {
    const key = transform({ input }, ({ input }) => attemptLockKey(input.attempt_id))
    acquireLockStep({ key, timeout: ATTEMPT_LOCK_TIMEOUT_S, ttl: ATTEMPT_LOCK_TTL_S })
    const attempt = markReconciledStep(input)
    releaseLockStep({ key })
    return new WorkflowResponse(attempt)
  }
)
