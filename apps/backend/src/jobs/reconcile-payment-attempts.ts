import type { MedusaContainer } from "@medusajs/framework/types"

import { runReconciler } from "../lib/reconcile-attempts"

// The job that finishes late payments and refunds (ADR 0138), every two minutes, under its lock
// (src/lib/reconcile-attempts.ts). The schedule reads the same in any time zone. A visit that
// fails is a log line with the attempt's id.
export default async function reconcilePaymentAttemptsJob(container: MedusaContainer) {
  await runReconciler(container)
}

export const config = {
  name: "reconcile-payment-attempts",
  schedule: "*/2 * * * *",
}
