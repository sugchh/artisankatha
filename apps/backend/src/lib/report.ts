import { scrubForSentry } from "@artisankatha/shared"
import type { Logger } from "@medusajs/framework/types"

import { causeOf } from "./errors"
import { isUnderWay } from "./locks"
import { captureError } from "./sentry"
import type { Run } from "./tries"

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
  | "cancel_unfinished"
  | "reconcile_failed"
  | "razorpay_start_failed"
  | "razorpay_extra_payment"
  | "razorpay_unmatched_payment"
  | "payment_not_captured"
  | "limit_reached"
  | "courier_event_failed"
  | "delivered_then_returned"
  | "tax_correction_failed"
  | "cod_capture_failed"
  | "capture_not_recorded"
  | "email_not_sent"
  | "follow_ups_failed"
  | "half_made_order"
  | "redis_emptied"

/**
 * The labels whose every record is an issue of its own in Sentry. Any other label is one issue: what it
 * names fails again until it is put right, and the issue's latest events have the ids. These are told
 * once, and an issue that is still open for one account would take the next one's in without an email.
 */
const AN_ISSUE_EACH: readonly FailureLabel[] = ["limit_reached"]

/** The ids of the records a failure is about, by name. A missing one reads `none`. */
type FailureIds = Readonly<Record<string, string | null | undefined>>

const named = (ids: FailureIds) =>
  Object.entries(ids).map(([name, id]) => [name, id ?? "none"] as const)

/**
 * Logs a failure and raises it in Sentry. The cause is an error, a workflow's plain copy of one, or
 * the store's own sentence. `why` is the cause in the log's words, where the error's own would say
 * too little.
 */
export function reportFailure(
  logger: Pick<Logger, "error">,
  label: FailureLabel,
  ids: FailureIds,
  cause: unknown,
  why: string = typeof cause === "string" ? cause : causeOf(cause)
): void {
  logFailure(logger, label, ids, why)
  const records = named(ids)
  const issue = AN_ISSUE_EACH.includes(label) ? [label, ...records.map(([, id]) => id)] : undefined
  captureError(cause, { label, ...Object.fromEntries(records) }, issue)
}

/**
 * Reports the failure of an order's follow-up, which the event bus tries again (ADR 0164): the log
 * has every try, and Sentry hears of the last alone. One that another run has in hand hasn't failed,
 * and that run reports its own.
 */
export function reportFollowUp(
  logger: Pick<Logger, "error">,
  label: FailureLabel,
  ids: FailureIds,
  cause: unknown,
  { lastTry = true }: Run = {}
): void {
  if (isUnderWay(cause)) return
  if (lastTry) reportFailure(logger, label, ids, cause)
  else logFailure(logger, label, ids, causeOf(cause))
}

/** Writes a failure's one line: its label, its ids and why. */
function logFailure(
  logger: Pick<Logger, "error">,
  label: FailureLabel,
  ids: FailureIds,
  why: string
): void {
  // Medusa's own sentence can quote an email, so the line's cause is scrubbed too.
  const facts = [...named(ids), ["cause", scrubForSentry(why)] as const]
  logger.error([label, ...facts.map(([name, fact]) => `${name}=${fact}`)].join(" "))
}
