import { scrubForSentry } from "@artisankatha/shared"
import type { Logger } from "@medusajs/framework/types"

import { causeOf } from "./errors"
import { captureError } from "./sentry"

// Where a failure the operator acts on goes (ADR 0150): one line in the log, and one error in
// Sentry, which emails the operator. Both name the kind of failure by a fixed label and the record
// by its ids, so the operator finds the attempt, the parcel or the order from either. The line ends
// with the cause in words that are safe in a log (causeOf, ADR 0144). Sentry gets the error itself,
// with its stack, through the shared scrubber.

/** What failed: the log line's first word, and Sentry's `label` tag. */
type FailureLabel =
  | "settle_failed"
  | "refund_failed"
  | "refund_blocked"
  | "reconcile_failed"
  | "razorpay_start_failed"
  | "razorpay_extra_payment"
  | "courier_event_failed"
  | "tax_correction_failed"
  | "cod_capture_failed"

/**
 * Logs a failure and raises it in Sentry. The cause is an error, a workflow's plain copy of one, or
 * the store's own sentence. A missing id reads `none`. `why` is the cause in the log's words, where
 * the error's own would say too little.
 */
export function reportFailure(
  logger: Pick<Logger, "error">,
  label: FailureLabel,
  ids: Readonly<Record<string, string | null | undefined>>,
  cause: unknown,
  why: string = typeof cause === "string" ? cause : causeOf(cause)
): void {
  const named = Object.entries(ids).map(([name, id]) => [name, id ?? "none"] as const)
  // Medusa's own sentence can quote an email, so the line's cause is scrubbed too.
  const facts = [...named, ["cause", scrubForSentry(why)] as const]
  logger.error([label, ...facts.map(([name, fact]) => `${name}=${fact}`)].join(" "))
  captureError(cause, { label, ...Object.fromEntries(named) })
}
