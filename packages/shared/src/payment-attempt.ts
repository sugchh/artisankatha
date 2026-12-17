// The payment attempt's words (CONTEXT.md: "Payment attempt", "Payment hold"), named once for the
// backend's table, its workflows and the storefront's reading of an attempt (ADR 0137). Pressing
// Pay holds the pieces being paid for PAYMENT_HOLD_MINUTES; a bag alone holds nothing. The sentence
// that states the hold reads the number here, and so does the deadline, so the two never part.
export const PAYMENT_HOLD_MINUTES = 10

// The attempt's seven statuses: `active` holds its pieces until its deadline; `settling` is
// becoming an order; `converted` has one; `expired` holds nothing any more, for one of the end
// reasons below; the three refund statuses follow a payment the store couldn't honour, which the
// job of slice 62 refunds.
export const PAYMENT_ATTEMPT_STATUSES = [
  "active",
  "settling",
  "converted",
  "expired",
  "refund_pending",
  "refunded",
  "refund_failed",
] as const
export type PaymentAttemptStatus = (typeof PAYMENT_ATTEMPT_STATUSES)[number]

// Why an attempt expired: a new start replaced it after the bag, the address or the way to pay
// changed; its deadline passed with no payment; or it was given up (a cash order that failed before
// it existed).
export const ATTEMPT_END_REASONS = ["superseded", "lapsed", "abandoned"] as const
export type AttemptEndReason = (typeof ATTEMPT_END_REASONS)[number]

// Which attempts a payment can still turn into an order: one that holds its pieces, or one that
// expired with its deadline passed or a replacement started, since a late payment can still reach
// it. An abandoned attempt never settles again.
export const SETTLEABLE_STATUSES = [
  "active",
  "settling",
  "expired",
] as const satisfies readonly PaymentAttemptStatus[]

/** Whether a payment can still settle the attempt into an order. */
export function attemptMaySettle(
  attempt: Readonly<{ status: PaymentAttemptStatus; end_reason: AttemptEndReason | null }>
): boolean {
  return (
    (SETTLEABLE_STATUSES as readonly PaymentAttemptStatus[]).includes(attempt.status) &&
    attempt.end_reason !== "abandoned"
  )
}
