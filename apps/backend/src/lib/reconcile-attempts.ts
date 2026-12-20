import { SETTLEABLE_STATUSES } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import { reconcileAction, type ReconcileAction } from "../modules/checkout/reconcile"
import type CheckoutModuleService from "../modules/checkout/service"
import { markAttemptReconciledWorkflow } from "../workflows/checkout/mark-attempt-reconciled"
import { refreshAttemptRefundWorkflow } from "../workflows/checkout/refresh-attempt-refund"
import { refundPaymentAttemptWorkflow } from "../workflows/checkout/refund-payment-attempt"
import { settlePaymentAttemptWorkflow } from "../workflows/checkout/settle-payment-attempt"
import { now } from "./clock"
import { reportFailure } from "./report"

// The job that finishes late payments (ADR 0138): every two minutes it finishes what a closed
// browser, a lost webhook, a stopped process or a Razorpay outage left behind. It reads the
// attempts that aren't finished, decides for each from its row and the clock whether this run is
// one of its tiers and what the visit does (modules/checkout/reconcile.ts), and acts through the
// workflows: settle; a pending refund read again; a refund Razorpay has no answer for made under
// its receipt; then the end of the visit (lapsed, given up, or as it is). Each visit can run twice
// and does nothing twice. A visit that fails is reported with the attempt's id and never stops
// the run; it ends nothing, but its time is still written, so a failing attempt keeps to its tier.
// One run at a time, under a lock that a second run, finding it held, leaves rather than waits
// for.

/** The lock one run of the job holds. */
export const RECONCILER_LOCK_KEY = "reconcile-payment-attempts"

/** How long a run's lock lives without the run renewing it, with Redis's locking: a stopped process frees it this soon. */
const RECONCILER_LOCK_EXPIRE_S = 120

/** Medusa's words when a lock is held past the wait, from its in-memory and its Redis locking alike. */
const LOCK_HELD = "Timed-out acquiring lock."

export type ReconcileVisit = Readonly<{ attempt_id: string; action: ReconcileAction }>

/** One run over every unfinished attempt; what it visited. */
export async function reconcilePaymentAttempts(
  container: MedusaContainer
): Promise<ReconcileVisit[]> {
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const at = now()
  const attempts = await checkout.listPaymentAttempts(
    {
      status: [...SETTLEABLE_STATUSES, "refund_pending"],
      // An abandoned attempt is finished. A "not abandoned" alone would leave out the attempts
      // with no end reason at all.
      $or: [{ end_reason: null }, { end_reason: { $ne: "abandoned" } }],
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
      ],
    }
  )

  const visits: ReconcileVisit[] = []
  for (const attempt of attempts) {
    const action = reconcileAction(attempt, at)
    if (!action) continue
    visits.push({ attempt_id: attempt.id, action })
    const failed = (cause: unknown) =>
      reportFailure(logger, "reconcile_failed", { attempt_id: attempt.id }, cause)
    const input = { attempt_id: attempt.id }
    const done = await visit(container, action, input).then(
      () => true,
      (cause: unknown) => {
        failed(cause)
        return false
      }
    )
    await markAttemptReconciledWorkflow(container)
      .run({ input: { ...input, may_end: done } })
      .catch(failed)
  }
  return visits
}

/**
 * What the visit does before it ends. Settle places no cash order: a cash attempt still holding is
 * a placement that stopped, which the end of the visit gives up. A refund Razorpay has no answer
 * for is made again from `refund_pending` alone, never from `refund_failed`, which is the
 * operator's.
 */
async function visit(
  container: MedusaContainer,
  action: ReconcileAction,
  input: Readonly<{ attempt_id: string }>
): Promise<unknown> {
  switch (action) {
    case "settle":
      return settlePaymentAttemptWorkflow(container).run({
        input: { ...input, place_cod_order: false },
      })
    case "redrive_refund":
      return refundPaymentAttemptWorkflow(container).run({
        input: { ...input, from: "refund_pending" },
      })
    case "refresh_refund":
      return refreshAttemptRefundWorkflow(container).run({ input })
    case "close":
      return undefined
  }
}

/**
 * The scheduled run: the lock, then the run, or nothing while another run holds the lock. Answers
 * what it visited, or null when it left the run to the one holding the lock.
 */
export async function runReconciler(container: MedusaContainer): Promise<ReconcileVisit[] | null> {
  const locking = container.resolve(Modules.LOCKING)
  let ran = false
  try {
    return await locking.execute(
      RECONCILER_LOCK_KEY,
      async () => {
        ran = true
        return reconcilePaymentAttempts(container)
      },
      { timeout: 1, expire: RECONCILER_LOCK_EXPIRE_S }
    )
  } catch (error) {
    if (!ran && error instanceof Error && error.message === LOCK_HELD) {
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        .info("reconcile-payment-attempts skipped: another run holds the lock")
      return null
    }
    throw error
  }
}
