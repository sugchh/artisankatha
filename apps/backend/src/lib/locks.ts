import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

// A job under a lock that another run may hold, where "held" is an answer and no failure: the
// reconciler leaves its run to the one holding the lock (ADR 0138), and an email is left to the run
// that is sending it (ADR 0164). Medusa's locking module says "held" with an error alone, which is
// read here and nowhere else.

/** Medusa's words when a lock is held past the wait, from its in-memory and its Redis locking alike. */
const LOCK_HELD = "Timed-out acquiring lock."

export type LockTimes = Readonly<{
  /** How long to wait for a lock that is held, in seconds. */
  timeout: number
  /**
   * How long the lock lives without its run renewing it, in seconds: a process that dies frees it
   * this soon. A run renews its lock for as long as it lasts, so a long job keeps it.
   */
  expire: number
}>

/** What came of a run: the job's answer, or that another run held the lock past the wait. */
export type RunUnderLock<Answer> =
  Readonly<{ held: false; answer: Answer }> | Readonly<{ held: true }>

/** Runs a job under a lock, unless another run holds the lock for the whole wait. */
export async function runUnderLock<Answer>(
  container: MedusaContainer,
  key: string,
  times: LockTimes,
  job: () => Promise<Answer>
): Promise<RunUnderLock<Answer>> {
  let started = false
  try {
    const answer = await container.resolve(Modules.LOCKING).execute(
      key,
      async () => {
        started = true
        return job()
      },
      times
    )
    return { held: false, answer }
  } catch (error) {
    // Once the job has started, the same words are of a lock the job itself waited for.
    if (!started && error instanceof Error && error.message === LOCK_HELD) return { held: true }
    throw error
  }
}
