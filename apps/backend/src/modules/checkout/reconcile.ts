import type { AttemptEndReason, PaymentAttemptStatus, PaymentProvider } from "@artisankatha/shared"

import { settleableAt } from "./attempt"

// The rule of the job that finishes late payments, over one attempt (ADR 0138): which run visits
// it, what the visit does, and how a visit ends an attempt no payment reached. The job is needed,
// not a fallback: Medusa's payment webhook route answers before it acts, and a browser can close
// after paying.
//
// Two tiers on `last_reconciled_at`, so an abandoned checkout doesn't cost thousands of Razorpay
// calls: every run (every 2 minutes) for an attempt's first 30 minutes, then once an hour. An
// attempt younger than 2 minutes is the shopper's own confirm's. Settle runs while a payment can
// still settle the attempt (`settleableAt`: active, settling or expired and not given up, until its
// settle window of 72 hours after the deadline closes), and only converts a cash attempt to an
// order that already exists; an expired one past the window is only closed, as abandoned. A pending
// refund is read again on the same tiers until Razorpay says processed or failed, past the 72 hours
// too, since a refund at normal speed takes 5 to 7 working days. One Razorpay has no answer for
// (the process stopped after the refund's obligation was written, or Razorpay couldn't be reached)
// is made again under its receipt. An abandoned, converted, refunded or failed refund attempt is
// never visited again: `refund_failed` is the operator's, through refund-attempt.

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

/** The age below which an attempt is left to the shopper's own confirm. */
const RECONCILE_MIN_AGE_MS = 2 * MINUTE_MS
/** The first tier: every run, for this long after the attempt started. */
const RECONCILE_FIRST_TIER_MS = 30 * MINUTE_MS
/** The second tier: at most one visit in this long. */
const RECONCILE_LATER_INTERVAL_MS = HOUR_MS
/** An expired attempt whose Razorpay order has no payment at all is given up this long after its deadline. */
const ABANDON_UNPAID_HOURS = 24

/** The columns of an attempt the rule reads. */
export type ReconcileSource = Readonly<{
  status: PaymentAttemptStatus
  end_reason: AttemptEndReason | null
  provider: PaymentProvider
  created_at: Date | string
  expires_at: Date | string
  last_reconciled_at: Date | string | null
  refund_id: string | null
}>

/** What one visit does: settle (then close), close alone, or move a pending refund on. */
export type ReconcileAction = "settle" | "close" | "refresh_refund" | "redrive_refund"

const time = (value: Date | string) => new Date(value).getTime()

/** Whether this run is one of the attempt's tiers. */
function due(attempt: ReconcileSource, now: Date): boolean {
  const at = now.getTime()
  const age = at - time(attempt.created_at)
  if (age < RECONCILE_MIN_AGE_MS) return false
  if (age < RECONCILE_FIRST_TIER_MS) return true
  return (
    attempt.last_reconciled_at === null ||
    at - time(attempt.last_reconciled_at) >= RECONCILE_LATER_INTERVAL_MS
  )
}

/** What this run does with the attempt, or null when it leaves it alone. */
export function reconcileAction(attempt: ReconcileSource, now: Date): ReconcileAction | null {
  if (!due(attempt, now)) return null
  if (attempt.status === "refund_pending") {
    return attempt.refund_id ? "refresh_refund" : "redrive_refund"
  }
  if (settleableAt(attempt, now)) return "settle"
  return attempt.status === "expired" && attempt.end_reason !== "abandoned" ? "close" : null
}

type AttemptEnding = Readonly<{ status: "expired"; end_reason: "lapsed" | "abandoned" }>

const ABANDONED: AttemptEnding = { status: "expired", end_reason: "abandoned" }

/**
 * How the visit ends an attempt settle left as it was. A cash attempt still holding is a placement
 * that stopped before its order existed, so it is given up: no money moved, and the job never
 * places an order the shopper didn't see go through. An active attempt whose deadline passed
 * lapses, so its hold stops counting; a payment that still comes takes the pieces again as a late
 * one. An expired one is given up once its settle window has passed, or a day after its deadline
 * when its Razorpay order has no payment at all. That last one needs Razorpay's word: without
 * `hasPayment` the answer is "ask_razorpay", and with it (whether the order has any payment, failed
 * ones included, or "unavailable" when Razorpay couldn't be asked, which decides nothing) the
 * ending. Null leaves the attempt as it is.
 */
export function attemptEnding(
  attempt: ReconcileSource,
  now: Date
): AttemptEnding | "ask_razorpay" | null
export function attemptEnding(
  attempt: ReconcileSource,
  now: Date,
  hasPayment: boolean | "unavailable"
): AttemptEnding | null
export function attemptEnding(
  attempt: ReconcileSource,
  now: Date,
  hasPayment?: boolean | "unavailable"
): AttemptEnding | "ask_razorpay" | null {
  if (
    attempt.provider === "cod" &&
    (attempt.status === "active" || attempt.status === "settling")
  ) {
    return ABANDONED
  }
  if (attempt.status === "active") {
    return time(attempt.expires_at) <= now.getTime()
      ? { status: "expired", end_reason: "lapsed" }
      : null
  }
  if (attempt.status !== "expired" || attempt.end_reason === "abandoned") return null
  if (!settleableAt(attempt, now)) return ABANDONED
  if (now.getTime() - time(attempt.expires_at) <= ABANDON_UNPAID_HOURS * HOUR_MS) return null
  if (hasPayment === undefined) return "ask_razorpay"
  return hasPayment === false ? ABANDONED : null
}
