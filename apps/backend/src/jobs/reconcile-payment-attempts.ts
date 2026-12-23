import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { runReconciler } from "../lib/reconcile-attempts"
import { reportFailure } from "../lib/report"

// The job that finishes late payments and refunds (ADR 0138), every two minutes, under its lock
// (src/lib/reconcile-attempts.ts). The schedule reads the same in any time zone. It starts with a
// second, past those in which Razorpay turns calls away (ADR 0170). A visit that
// fails is reported with the attempt's id, and a run that stops before its visits with none: while
// every run stops, no late payment is finished.
export default async function reconcilePaymentAttemptsJob(container: MedusaContainer) {
  try {
    await runReconciler(container)
  } catch (error) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    reportFailure(logger, "reconcile_failed", { attempt_id: null }, error)
    throw error
  }
}

export const config = {
  name: "reconcile-payment-attempts",
  schedule: "40 */2 * * * *",
}
