import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { RECONCILER_LOCK_KEY } from "../../src/lib/reconcile-attempts"

// The job that finishes late payments runs one run at a time, under its lock (ADR 0138). The HTTP
// tests never run it on its schedule (setup.js), so this lock is held only to show a run leaving
// the lock to the run that holds it.

/** Holds the job's lock until the returned function releases it. */
export async function holdReconciler(container: MedusaContainer): Promise<() => Promise<void>> {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let acquired: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    acquired = resolve
  })
  const holding = container.resolve(Modules.LOCKING).execute(
    RECONCILER_LOCK_KEY,
    async () => {
      acquired()
      await gate
    },
    { timeout: 30, expire: 60 }
  )
  await Promise.race([held, holding])
  return async () => {
    release()
    await holding
  }
}
