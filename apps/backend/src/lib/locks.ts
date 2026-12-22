import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import type { Run } from "./tries"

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
    if (!started && isLockHeld(error)) return { held: true }
    throw error
  }
}

/** A second run leaves after a second. A process that dies frees the lock within 2 minutes. */
const JOB_LOCK: LockTimes = { timeout: 1, expire: 120 }

/**
 * One run of a scheduled job, under a lock of the job's name: Medusa may start a run while another
 * goes on. Answers what the run did, or null when it left the work to the run that holds the lock.
 */
export async function runJob<Answer>(
  container: MedusaContainer,
  name: string,
  job: () => Promise<Answer>
): Promise<Answer | null> {
  const run = await runUnderLock(container, name, JOB_LOCK, job)
  if (!run.held) return run.answer
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info(`${name} skipped: another run holds the lock`)
  return null
}

/** Whether an error, or a workflow's plain copy of one, says that a lock was held past the wait. */
export function isLockHeld(error: unknown): boolean {
  return (error as { message?: unknown } | null)?.message === LOCK_HELD
}

/** A run that may wait less for a lock than its follow-up does by itself, in seconds. */
export type LockedRun = Run & Readonly<{ wait?: number }>

/** What a follow-up does under a lock, in the words of a report, and the ids of what it does it for. */
type Work = Readonly<{ name: string; ids: Readonly<Record<string, string>> }>

/**
 * What a follow-up throws that left its work alone, since another run held its lock past the wait:
 * one that has the work in hand, and reports its own failure, or one that died a moment ago. Nothing
 * has failed, so nothing is reported (lib/report.ts). It throws all the same, so the event bus tries
 * again.
 */
class UnderWay extends Error {
  constructor({ name, ids }: Work) {
    const facts = Object.entries(ids).map(([of, id]) => `${of}=${id}`)
    super([`${name} under way in another run`, ...facts].join(" "))
    this.name = "UnderWay"
  }
}

/**
 * Whether what a follow-up threw says only that another run has its work in hand. An order's two
 * emails throw one error for both (lib/order-notifications.ts): true when it holds for each of them.
 */
export function isUnderWay(error: unknown): boolean {
  if (error instanceof AggregateError) return error.errors.every(isUnderWay)
  return error instanceof UnderWay
}

/** Does a follow-up's work under its lock, or throws when another run has it in hand (`isUnderWay`). */
export async function workUnderLock<Answer>(
  container: MedusaContainer,
  { key, timeout, expire }: LockTimes & Readonly<{ key: string }>,
  work: Work,
  run: LockedRun | undefined,
  job: () => Promise<Answer>
): Promise<Answer> {
  const times = { timeout: run?.wait ?? timeout, expire }
  const done = await runUnderLock(container, key, times, job)
  if (done.held) throw new UnderWay(work)
  return done.answer
}
