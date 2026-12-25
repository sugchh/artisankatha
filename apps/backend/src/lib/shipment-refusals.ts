import { MedusaError } from "@medusajs/framework/utils"

// The two refusals of Create shipment that the store can do something about itself (ADR 0192). The plan
// finds them while it holds the lock that the work for them needs, so it refuses the press with a code,
// and the press does the work once the lock is free (create-shipment.ts).

/** A refund of the order went that the order doesn't show yet: it is written down, and the press stops. */
export const REFUNDS_TO_WRITE = "refunds_to_write"

/** The order's invoice may only lack the credit note of a refund: it is issued, and the plan looks again. */
export const NOTES_TO_ISSUE = "notes_to_issue"

const refusal = (code: string) => (words: string) =>
  new MedusaError(MedusaError.Types.NOT_ALLOWED, words, code)

export const refundsToWrite = refusal(REFUNDS_TO_WRITE)
export const notesToIssue = refusal(NOTES_TO_ISSUE)
