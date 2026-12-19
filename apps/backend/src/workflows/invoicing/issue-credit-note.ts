import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import { issueCreditNoteStep, type IssueCreditNoteInput } from "./steps/issue-credit-note"

// Issues a credit note against an order's invoice (ADR 0144) through issueCreditNoteStep alone,
// once per refund, return or cancellation, as the corrections rule asks (src/lib/tax-corrections.ts).
// Run again for the same one, it answers the note that answers it, and says it issued none.
export const issueCreditNoteWorkflow = createWorkflow(
  "issue-credit-note",
  function (input: IssueCreditNoteInput) {
    return new WorkflowResponse(issueCreditNoteStep(input))
  }
)
