import type { MedusaContainer } from "@medusajs/framework/types"

import { RECONCILER_LOCK_KEY } from "../../src/lib/reconcile-attempts"
import { holdLock } from "./locks"

// The job that finishes late payments runs one run at a time, under its lock (ADR 0138). The HTTP
// tests never run it on its schedule (setup.js), so this lock is held only to show a run leaving
// the lock to the run that holds it.

/** Holds the job's lock until the returned function releases it. */
export function holdReconciler(container: MedusaContainer): Promise<() => Promise<void>> {
  return holdLock(container, RECONCILER_LOCK_KEY)
}
