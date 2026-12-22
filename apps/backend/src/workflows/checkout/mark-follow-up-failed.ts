import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import { markFollowUpFailedStep, type MarkFollowUpFailedInput } from "./steps/mark-follow-up-failed"

// The follow-up job failed at something of an attempt's order (ADR 0168), and leaves it for an hour.
// It takes no lock on the attempt, as the reconciler's visit does: it reads nothing first and writes
// a column that nothing else writes, and a run that waited here for a settle could outlast the minute
// that a release gives it.

export const markFollowUpFailedWorkflow = createWorkflow(
  "mark-follow-up-failed",
  function (input: MarkFollowUpFailedInput) {
    return new WorkflowResponse(markFollowUpFailedStep(input))
  }
)
