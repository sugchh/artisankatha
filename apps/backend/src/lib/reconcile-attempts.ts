import { SETTLEABLE_STATUSES } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import { REFUND_ATTEMPT_STATUSES, SETTLE_WINDOW_HOURS } from "../modules/checkout/attempt"
import {
  lastLook,
  lastLookMadeBetween,
  reconcileAction,
  refundsFailingAfter,
  type ReconcileAction,
} from "../modules/checkout/reconcile"
import type CheckoutModuleService from "../modules/checkout/service"
import { markAttemptReconciledWorkflow } from "../workflows/checkout/mark-attempt-reconciled"
import { refreshAttemptRefundWorkflow } from "../workflows/checkout/refresh-attempt-refund"
import { refundPaymentAttemptWorkflow } from "../workflows/checkout/refund-payment-attempt"
import { settlePaymentAttemptWorkflow } from "../workflows/checkout/settle-payment-attempt"
import { now } from "./clock"
import { runJob } from "./jobs"
import { findOrderless } from "./orderless"
import { reportFailure } from "./report"

// The job that finishes late payments (ADR 0138): every two minutes it finishes what a closed
// browser, a lost webhook, a stopped process or a Razorpay outage left behind. It reads the
// attempts that aren't finished, decides for each from its row and the clock whether this run is
// one of its tiers and what the visit does (modules/checkout/reconcile.ts), and acts through the
// workflows: settle; a pending refund read again; a refund that Razorpay has no answer for, or refused,
// made under its receipt (ADR 0200); the last look once an attempt's time is over, at those that had ended
// too (ADR 0190); then the end of the visit (lapsed, given up, or as it is). It also has settle make an
// order again that its attempt names and that isn't there any more (ADR 0167). Each visit can run twice
// and does nothing twice. A visit that fails is reported with the attempt's id and never stops
// the run; it ends nothing, but its time is still written, so a failing attempt keeps to its tier.
// One run at a time, under a lock that a second run, finding it held, leaves rather than waits
// for.

/** The lock one run of the job holds. */
export const RECONCILER_LOCK_KEY = "reconcile-payment-attempts"

/**
 * How long a run goes on to one more visit. While Razorpay doesn't answer, each visit waits for it, and a run
 * over all of them would last until it is given up (lib/lease.ts), or be taken for a job that has stopped
 * (lib/jobs.ts, ADR 0211). The next run begins with those that this one left.
 */
const NEXT_VISIT_WITHIN_MS = 5 * 60_000

export type ReconcileVisit = Readonly<{ attempt_id: string; action: ReconcileAction }>

/** One run over the unfinished attempts; what it visited. */
export async function reconcilePaymentAttempts(
  container: MedusaContainer
): Promise<ReconcileVisit[]> {
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const at = now()
  const ended = lastLookMadeBetween(at)
  const attempts = await checkout.listPaymentAttempts(
    {
      $or: [
        {
          status: [...SETTLEABLE_STATUSES, "refund_pending"],
          // An abandoned attempt is finished. A "not abandoned" alone would leave out the attempts
          // with no end reason at all.
          $or: [{ end_reason: null }, { end_reason: { $ne: "abandoned" } }],
        },
        {
          // Those that ended, once their window has closed (ADR 0190).
          provider: "razorpay",
          status: ["converted", "expired", ...REFUND_ATTEMPT_STATUSES],
          created_at: { $gt: ended.after, $lt: ended.before },
        },
        {
          // The refunds that failed, for as long as they are tried (ADR 0200).
          status: "refund_failed",
          $or: [
            { refund_failing_since: null },
            { refund_failing_since: { $gte: refundsFailingAfter(at) } },
          ],
        },
      ],
    },
    {
      select: [
        "id",
        "status",
        "end_reason",
        "provider",
        "created_at",
        "expires_at",
        "last_reconciled_at",
        "refund_id",
        "refund_failing_since",
        "late",
      ],
    }
  )

  const settledSince = new Date(at.getTime() - SETTLE_WINDOW_HOURS * 3_600_000)
  const converted = await checkout.listPaymentAttempts(
    { status: "converted", settled_at: { $gt: settledSince } },
    { select: ["id", "status", "order_id"] }
  )
  // The one that has waited longest is first, so a run that stops at its time leaves none out for good. A last
  // look that Razorpay doesn't answer leaves no time behind, so those come after the rest. Nor does a payment
  // that waits for a cash order, which is first at each run for the ten minutes that it can wait (ADR 0205).
  const visitedAt = ({ last_reconciled_at: visited }: (typeof attempts)[number]) =>
    visited ? new Date(visited).getTime() : 0
  const unfinished = [...attempts]
    .sort((one, other) => visitedAt(one) - visitedAt(other))
    .flatMap((attempt): ReconcileVisit[] => {
      const action = lastLook(attempt, at) ?? reconcileAction(attempt, at)
      return action ? [{ attempt_id: attempt.id, action }] : []
    })
  const due: ReconcileVisit[] = [
    ...(await findOrderless(container, converted)).map(({ id }): ReconcileVisit => ({
      attempt_id: id,
      action: "remake",
    })),
    ...unfinished.filter(({ action }) => action !== "look"),
    ...unfinished.filter(({ action }) => action === "look"),
  ]
  const visits: ReconcileVisit[] = []
  for (const visiting of due) {
    const { attempt_id, action } = visiting
    if (now().getTime() - at.getTime() > NEXT_VISIT_WITHIN_MS) {
      logger.info(`${RECONCILER_LOCK_KEY} stopped at its time: the next run goes on`)
      break
    }
    visits.push(visiting)
    const failed = (cause: unknown) =>
      reportFailure(logger, "reconcile_failed", { attempt_id }, cause)
    const input = { attempt_id }
    const done = await visit(container, action, input).catch((cause: unknown) => {
      failed(cause)
      return false
    })
    // An attempt that had ended is looked at once, and its time says that it was. The next run comes back to
    // one that waits for a cash order, whatever its tier.
    if (done === "next_run" || (action === "look" && !done)) continue
    await markAttemptReconciledWorkflow(container)
      .run({ input: { ...input, at, may_end: done } })
      .catch(failed)
  }
  return visits
}

/**
 * What the visit does before it ends. Settle places no cash order: a cash attempt still holding is
 * a placement that stopped, which the end of the visit gives up. A refund is made again until Razorpay
 * takes it. One that Razorpay took and then failed isn't: that one is the operator's, and the visit only
 * looks whether its money went back since (ADR 0200). Answers whether the visit may end the attempt: not
 * while Razorpay couldn't be asked about it for the last time. While its bag is being ordered in cash it
 * answers that the visit is the next run's (ADR 0205).
 */
async function visit(
  container: MedusaContainer,
  action: ReconcileAction,
  input: Readonly<{ attempt_id: string }>
): Promise<boolean | "next_run"> {
  switch (action) {
    case "settle": {
      const { result } = await settlePaymentAttemptWorkflow(container).run({
        input: { ...input, place_cod_order: false },
      })
      return result.placing ? "next_run" : true
    }
    // Its shopper has read that the order was placed, in cash too.
    case "remake":
      await settlePaymentAttemptWorkflow(container).run({
        input: { ...input, place_cod_order: true },
      })
      return true
    case "close":
    case "look": {
      const { result } = await settlePaymentAttemptWorkflow(container).run({
        input: { ...input, place_cod_order: false, closed_too: true },
      })
      return result.placing ? "next_run" : !result.unread
    }
    case "redrive_refund":
      await refundPaymentAttemptWorkflow(container).run({
        input: { ...input, from: "refund_pending" },
      })
      return true
    case "retry_refund":
      await refundPaymentAttemptWorkflow(container).run({
        input: { ...input, from: "refund_failed" },
      })
      return true
    case "refresh_refund":
      await refreshAttemptRefundWorkflow(container).run({ input })
      return true
  }
}

/**
 * The scheduled run: the lock, then the run, or nothing while another run holds the lock. Answers
 * what it visited, or null when it left the run to the one holding the lock.
 */
export function runReconciler(container: MedusaContainer): Promise<ReconcileVisit[] | null> {
  return runJob(container, RECONCILER_LOCK_KEY, () => reconcilePaymentAttempts(container))
}
