import { formatINR, type Paise } from "./money"

// The payment attempt's words (CONTEXT.md: "Payment attempt", "Payment hold"), named once for the
// backend's table, its workflows and the storefront's reading of an attempt (ADR 0137). Pressing
// Pay holds the pieces being paid for PAYMENT_HOLD_MINUTES; a bag alone holds nothing. The sentence
// that states the hold reads the number here, and so does the deadline, so the two never part.
export const PAYMENT_HOLD_MINUTES = 10

/** How many of an account's holds can run out unpaid in an hour before paying online pauses (ADR 0137). */
export const HOLDS_AN_HOUR = 3

/** The least an order comes to: ₹1, the smallest amount that Razorpay takes (ADR 0194). */
const LEAST_ORDER_PAISE = 100

/** Whether an order of this total can be paid for, online or in cash. */
export function isPayable(total_paise: number): boolean {
  return total_paise >= LEAST_ORDER_PAISE
}

// The attempt's seven statuses: `active` holds its pieces until its deadline; `settling` is
// becoming an order; `converted` has one; `expired` holds nothing any more, for one of the end
// reasons below; the three refund statuses follow a payment the store couldn't honour, which the
// job that finishes late payments refunds.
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
// changed; its deadline passed with no payment, which it keeps when one comes later; or it was given up
// (a cash order that failed before it existed).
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

// Razorpay's own statuses for a refund, as the attempt records them.
export const REFUND_STATUSES = ["pending", "processed", "failed"] as const
export type RefundStatus = (typeof REFUND_STATUSES)[number]

// Why the store gives a payment back that made no order (ADR 0138, ADR 0190): the bag or its address
// changed while the shopper paid, or Pay was pressed again; the bag became a cash order (ADR 0205); a piece
// was gone when the payment came; or the store couldn't make the order, though nothing the shopper did was
// in its way. The shopper's email and the storefront word it.
export const REFUND_REASONS = [
  "bag_changed",
  "paid_in_cash_instead",
  "unavailable",
  "order_not_made",
] as const
export type RefundReason = (typeof REFUND_REASONS)[number]

/** Why a payment goes back whose bag became a cash order, in its email and on the payment-confirming page (ADR 0205). */
export function paidInCashSentence(amount: Paise): string {
  return `You chose cash on delivery after paying online, so we're refunding your ${formatINR(amount)} online payment.`
}

// How long a refund takes to reach the account it came from at Razorpay's normal speed, which an
// optimum-speed refund falls back to: every sentence about money coming back states it, on the
// storefront and in email.
export const REFUND_WORKING_DAYS = "5 to 7 working days"
