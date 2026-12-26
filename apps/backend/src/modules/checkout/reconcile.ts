import type { AttemptEndReason, PaymentAttemptStatus, PaymentProvider } from "@artisankatha/shared"

import {
  REFUND_ATTEMPT_STATUSES,
  SETTLE_WINDOW_HOURS,
  pastSettleWindow,
  settleWindowEnd,
  settleableAt,
} from "./attempt"

// The rule of the job that finishes late payments, over one attempt (ADR 0138): which run visits
// it, what the visit does, and how a visit ends an attempt no payment reached. The job is needed,
// not a fallback: Medusa's payment webhook route answers before it acts, and a browser can close
// after paying.
//
// Two tiers on `last_reconciled_at`, so an abandoned checkout doesn't cost thousands of Razorpay
// calls: every run (every 2 minutes) for an attempt's first 30 minutes, then once an hour. An
// attempt younger than 2 minutes is the shopper's own confirm's. Settle runs while a payment can
// still settle the attempt (`settleableAt`: active, settling or expired and not given up, until its
// settle window of 72 hours after its first deadline closes), and only converts a cash attempt to an
// order that already exists. Once the window has closed the attempt gets one last look (ADR 0190),
// whatever its status: Razorpay's payments are read once more, a payment that made no order goes
// back, one beside the order is told to the operator, and an attempt that was still open ends as
// abandoned, or as refunded. A look that Razorpay doesn't answer is taken again. One whose payment
// went back, or is still on its way, gets the look too, since a second payment can have come after. A pending
// refund is read again on the same tiers until Razorpay says processed or failed, past the 72 hours
// too, since a refund at normal speed takes 5 to 7 working days. One Razorpay has no answer for
// (the process stopped after the refund's obligation was written, or Razorpay couldn't be reached)
// is made again under its receipt. One that failed has a pace of its own (ADR 0200): once an hour for
// three days from when it first failed, then once a day, for 30 days in all. An attempt that has ended is
// never visited again but for that last look.

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** The age below which an attempt is left to the shopper's own confirm. */
const RECONCILE_MIN_AGE_MS = 2 * MINUTE_MS
/** The first tier: every run, for this long after the attempt started. */
const RECONCILE_FIRST_TIER_MS = 30 * MINUTE_MS
/** The second tier: at most one visit in this long. */
const RECONCILE_LATER_INTERVAL_MS = HOUR_MS
/** An expired attempt whose Razorpay order has no payment at all is given up this long after its deadline. */
const ABANDON_UNPAID_HOURS = 24
/** How long after its window closed an attempt that had ended still gets its last look. */
const LAST_LOOK_WITHIN_MS = 7 * DAY_MS
/** How long a refund that failed is tried once an hour, from when it first failed. It is once a day after. */
const REFUND_HOURLY_FOR_MS = 3 * DAY_MS
/** How long it is tried in all. */
const REFUND_TRIED_FOR_MS = 30 * DAY_MS

/** The statuses of an attempt whose payment made its order, or goes back, or went. */
const LOOKED_AT_ONCE: readonly PaymentAttemptStatus[] = ["converted", ...REFUND_ATTEMPT_STATUSES]

/** The columns of an attempt the rule reads. */
export type ReconcileSource = Readonly<{
  status: PaymentAttemptStatus
  end_reason: AttemptEndReason | null
  provider: PaymentProvider
  created_at: Date | string
  expires_at: Date | string
  last_reconciled_at: Date | string | null
  refund_id: string | null
  refund_failing_since: Date | string | null
  late?: boolean
}>

/**
 * What one visit does: settle, and end it when that left nothing to wait for; take the last look at an
 * attempt that is still open and close it, or at one that had ended; move a pending refund on, or one that
 * failed; or make an order again that isn't there any more (lib/orderless.ts), which no rule over the attempt
 * alone can tell.
 */
export type ReconcileAction =
  "settle" | "close" | "look" | "refresh_refund" | "redrive_refund" | "retry_refund" | "remake"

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

/**
 * Whether this run tries a refund that failed (ADR 0200). Its last try was the job's last visit, or the
 * settling that met the first failure, whichever came later. One from before the store kept when it first
 * failed starts its 30 days now.
 */
function refundDue(attempt: ReconcileSource, now: Date): boolean {
  const at = now.getTime()
  const { refund_failing_since: since, last_reconciled_at: visited } = attempt
  const failing = since === null ? 0 : at - time(since)
  const tried = Math.max(since === null ? 0 : time(since), visited === null ? 0 : time(visited))
  const again = failing < REFUND_HOURLY_FOR_MS ? HOUR_MS : DAY_MS
  return failing <= REFUND_TRIED_FOR_MS && at - tried >= again
}

/** Since when a refund may have been failing that is still tried. */
export function refundsFailingAfter(now: Date): Date {
  return new Date(now.getTime() - REFUND_TRIED_FOR_MS)
}

/**
 * Whether the job still sends the refund of an attempt whose refund failed: nothing of it has gone, and its
 * 30 days aren't over (ADR 0200).
 */
export function isRefundStillTried(
  attempt: Pick<ReconcileSource, "status" | "refund_id" | "refund_failing_since">,
  now: Date
): boolean {
  const { status, refund_id, refund_failing_since: since } = attempt
  if (status !== "refund_failed" || refund_id !== null) return false
  return since === null || time(since) >= refundsFailingAfter(now).getTime()
}

/** What this run does with the attempt, or null when it leaves it alone. */
export function reconcileAction(attempt: ReconcileSource, now: Date): ReconcileAction | null {
  if (attempt.status === "refund_failed") return refundDue(attempt, now) ? "retry_refund" : null
  if (!due(attempt, now)) return null
  if (attempt.status === "refund_pending") {
    return attempt.refund_id ? "refresh_refund" : "redrive_refund"
  }
  if (settleableAt(attempt, now)) return "settle"
  return attempt.status === "expired" && attempt.end_reason !== "abandoned" ? "close" : null
}

/**
 * The last look at an attempt whose settle window has closed (ADR 0190), or null when it isn't due.
 * One that is still active or settling is closed whenever this is asked, once an hour until it is: a
 * backend that was away for days comes back to it too. One that converted, was abandoned or gave its
 * payment back is looked at once, in the days after its window: nobody else would find a payment that its
 * bank answered late. One whose refund is still on its way has that look before its next visit, whose
 * time would say that it had been. A cash attempt that ended has no payment to look for.
 */
export function lastLook(attempt: ReconcileSource, now: Date): "close" | "look" | null {
  if (!pastSettleWindow(attempt, now)) return null
  if (attempt.status === "active" || attempt.status === "settling") {
    return due(attempt, now) ? "close" : null
  }
  const ended = LOOKED_AT_ONCE.includes(attempt.status) || attempt.end_reason === "abandoned"
  if (attempt.provider !== "razorpay" || !ended) return null
  const closed = settleWindowEnd(attempt).getTime()
  if (now.getTime() - closed > LAST_LOOK_WITHIN_MS) return null
  const looked = attempt.last_reconciled_at !== null && time(attempt.last_reconciled_at) > closed
  return looked ? null : "look"
}

/** When the attempts were made that may be due the last look of `lastLook`, though they have ended. */
export function lastLookMadeBetween(now: Date): Readonly<{ after: Date; before: Date }> {
  const before = now.getTime() - SETTLE_WINDOW_HOURS * HOUR_MS
  return { after: new Date(before - LAST_LOOK_WITHIN_MS - HOUR_MS), before: new Date(before) }
}

type AttemptEnding = Readonly<{ status: "expired"; end_reason: "lapsed" | "abandoned" }>

const ABANDONED: AttemptEnding = { status: "expired", end_reason: "abandoned" }

/**
 * How the visit ends an attempt settle left as it was. A cash attempt still holding is a placement
 * that stopped before its order existed, so it is given up: no money moved, and the job never
 * places an order the shopper didn't see go through. An active attempt whose deadline passed
 * lapses, so its hold stops counting; a payment that still comes takes the pieces again as a late
 * one. One still active or settling once its settle window has closed is given up: its last look
 * found no money (ADR 0190). An expired one is given up once its settle window has passed, or a day
 * after its deadline when its Razorpay order has no payment at all. That last one needs Razorpay's
 * word: without `hasPayment` the answer is "ask_razorpay", and with it (whether the order has any
 * payment, failed ones included, or "unavailable" when Razorpay couldn't be asked, which decides
 * nothing) the ending. Null leaves the attempt as it is.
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
  const stillOpen = attempt.status === "active" || attempt.status === "settling"
  if (stillOpen && pastSettleWindow(attempt, now)) return ABANDONED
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
