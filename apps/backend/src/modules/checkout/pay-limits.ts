import { BUSINESS, type OnlineClosedReason, type PaymentProvider } from "@artisankatha/shared"

import { REFUND_ATTEMPT_STATUSES } from "./attempt"
import {
  HOLD_ALLOWANCE,
  holdStart,
  roomAgain,
  unpaidHoldStarts,
  type AllowanceSource,
} from "./holds"

// The limits on one shopper (ADR 0195), over their payment attempts of the last day and their cash orders
// on their way. The numbers are the business record's. The reads, among them which accounts are one
// shopper's (ADR 0210), the refusals and the operator's word are lib/pay-limits.ts's.

const DAY_MINUTES = 24 * 60

/** How far back the limits look. */
export const LIMITS_LOOK_BACK_MS = DAY_MINUTES * 60_000

/** The columns of an attempt the limits read. */
export type LimitSource = AllowanceSource &
  Readonly<{
    last_error: string | null
    refund_taken_at: Date | string | null
    created_at: Date | string
  }>

/** Paying online closed to an account: why, and when it opens again. */
export type ClosedUntil<Reason extends OnlineClosedReason = OnlineClosedReason> = Readonly<{
  reason: Reason
  opens_at: Date
}>

/** The limits of a day, each of which is a refusal's code. */
type DayLimit = Exclude<OnlineClosedReason, "holds_an_hour">

/** The one that ends last, since the others are over by then. */
export function laterOf<Reason extends OnlineClosedReason>(
  closed: readonly (ClosedUntil<Reason> | null)[]
): ClosedUntil<Reason> | null {
  return (
    closed
      .flatMap((one) => (one ? [one] : []))
      .sort((a, b) => b.opens_at.getTime() - a.opens_at.getTime())[0] ?? null
  )
}

/**
 * When each payment went back because the bag wasn't what was paid for any more: the shopper changed it,
 * or pressed Pay again and then paid the first one. One that went back for the store's own sake never
 * counts: a piece that was gone, or an order that couldn't be made. Nor does one whose bag was ordered in
 * cash (ADR 0205). While Razorpay hasn't taken the refund yet, its hold's start stands in.
 */
function sentBackAt(attempts: readonly LimitSource[]): number[] {
  return attempts
    .filter(
      ({ status, last_error }) =>
        REFUND_ATTEMPT_STATUSES.includes(status) && last_error === "attempt_superseded"
    )
    .map((attempt) =>
      attempt.refund_taken_at ? new Date(attempt.refund_taken_at).getTime() : holdStart(attempt)
    )
}

/**
 * When each hold started that nobody paid for in its ten minutes. One whose payment came later and went
 * back, for whatever reason, stays what it was when it ran out (`ranOutUnpaid`). Without that, each such
 * payment would free a hold: two bags with the same piece could take turns, and never meet the six. Its
 * own start is the row's, since taking its pieces again moves the deadline.
 */
function holdsOfTheDay(attempts: readonly LimitSource[]): number[] {
  const lost = attempts.filter(
    ({ status, end_reason }) => REFUND_ATTEMPT_STATUSES.includes(status) && end_reason === "lapsed"
  )
  const starts = lost.map((one) =>
    one.late ? Math.min(holdStart(one), new Date(one.created_at).getTime()) : holdStart(one)
  )
  return [...unpaidHoldStarts(attempts), ...starts]
}

/**
 * Whether paying online is closed to the account now, and until when: its unpaid holds of a day are used
 * up, or as many payments of a day went back for a changed bag. With both, the later one says.
 */
export function onlineClosed(
  attempts: readonly LimitSource[],
  now: Date
): ClosedUntil<DayLimit> | null {
  const { unpaid_holds_a_day, payments_back_a_day } = BUSINESS.pay_limits
  const until = (reason: DayLimit, times: number[], count: number) => {
    const opens_at = roomAgain(times, { count, minutes: DAY_MINUTES }, now)
    return opens_at && { reason, opens_at }
  }
  return laterOf([
    until("unpaid_limit", holdsOfTheDay(attempts), unpaid_holds_a_day),
    until("payments_back_limit", sentBackAt(attempts), payments_back_a_day),
  ])
}

/**
 * Whether paying online pauses for the account now, and until when: three of its holds of the last hour
 * went unpaid (ADR 0137). The press counts the same by itself (assert-hold-allowance.ts).
 */
export function hourClosed(
  attempts: readonly LimitSource[],
  now: Date
): ClosedUntil<"holds_an_hour"> | null {
  const { holds: count, minutes } = HOLD_ALLOWANCE
  const opens_at = roomAgain(unpaidHoldStarts(attempts), { count, minutes }, now)
  return opens_at && { reason: "holds_an_hour", opens_at }
}

/** A limit as the operator hears of it. */
export type LimitKind = "unpaid_holds" | "payments_back" | "cash_orders"

export type LimitFacts = Readonly<{
  provider: PaymentProvider
  attempts: readonly LimitSource[]
  /** The cash orders on their way to the shopper, or to their mobile number: the more of the two. */
  cash_orders: number
}>

/**
 * The limits that this press of Pay or Place order fills, or finds full. So the operator hears of an
 * account that takes all it can and never presses once more.
 */
export function limitsReached(
  { provider, attempts, cash_orders }: LimitFacts,
  now: Date
): LimitKind[] {
  const { unpaid_holds_a_day, payments_back_a_day, open_cash_orders } = BUSINESS.pay_limits
  if (provider === "cod") return cash_orders + 1 >= open_cash_orders ? ["cash_orders"] : []
  const inTheDay = (times: number[]) =>
    times.filter((time) => time > now.getTime() - LIMITS_LOOK_BACK_MS).length
  return [
    ...(inTheDay(holdsOfTheDay(attempts)) + 1 >= unpaid_holds_a_day
      ? ["unpaid_holds" as const]
      : []),
    ...(inTheDay(sentBackAt(attempts)) + 1 >= payments_back_a_day
      ? ["payments_back" as const]
      : []),
  ]
}
