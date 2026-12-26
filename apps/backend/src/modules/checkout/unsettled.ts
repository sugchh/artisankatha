import { attemptMaySettle } from "@artisankatha/shared"

import { settleWindowEnd } from "./attempt"
import { HOLDING_STATUSES, isLiveHold } from "./holds"
import { refundsFailingAfter, type ReconcileSource } from "./reconcile"

// Whether an account has a payment that isn't over (ADR 0215). Such a payment can still become an order, or
// is the store's to give back, and only the account says whose it is.

/** What is left of a payment: it can still be made or make its order, it could still arrive, or it goes back. */
export type Unsettled =
  | Readonly<{ kind: "open"; attempt_id: string }>
  | Readonly<{ kind: "may_arrive"; attempt_id: string; until: Date }>
  | Readonly<{ kind: "going_back" | "not_sent_back"; attempt_id: string }>

/** The job looks at an attempt once an hour, so it ends one within an hour after its window. */
const JOB_COMES_WITHIN_MS = 60 * 60_000

type Source = ReconcileSource & Readonly<{ id: string }>

function unsettledOf(attempt: Source, now: Date): Unsettled | null {
  const { id: attempt_id, status, refund_failing_since: since } = attempt
  // One whose hold ran out stays `active` until the job's next run, and nobody pays in its window any more.
  const ranOut = status === "active" && attempt.provider === "razorpay" && !isLiveHold(attempt, now)
  if (HOLDING_STATUSES.includes(status) && !ranOut) return { kind: "open", attempt_id }
  if (attemptMaySettle(attempt)) {
    const until = new Date(settleWindowEnd(attempt).getTime() + JOB_COMES_WITHIN_MS)
    return { kind: "may_arrive", attempt_id, until }
  }
  if (status === "refund_pending") return { kind: "going_back", attempt_id }
  // The operator has been told of it each day of the 30 that it is tried for (ADR 0200).
  const isOwed = since === null || new Date(since) >= refundsFailingAfter(now)
  return status === "refund_failed" && isOwed ? { kind: "not_sent_back", attempt_id } : null
}

const FIRST: readonly Unsettled["kind"][] = ["open", "not_sent_back", "going_back", "may_arrive"]

/** The payment among an account's attempts that keeps it from being closed, the most pressing one, or null. */
export function findUnsettled(attempts: readonly Source[], now: Date): Unsettled | null {
  const left = attempts.flatMap((attempt) => unsettledOf(attempt, now) ?? [])
  const latest = (one: Unsettled) => (one.kind === "may_arrive" ? one.until.getTime() : 0)
  return (
    left.sort(
      (a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind) || latest(b) - latest(a)
    )[0] ?? null
  )
}
