import { AsyncLocalStorage } from "node:async_hooks"

// How long a run may hold a lock (ADR 0167). A lock is renewed for as long as its run goes on, so that a
// long one keeps it. But a run can go on for ever: Postgres ends a connection in the middle of a
// transaction, as when it is restarted, and what waits for its answer never hears. Its lock was then
// renewed until the backend was restarted, and nothing else could work on that order. So every run has
// an end. After it the lock is free, and whoever waits for the run hears that it was given up.
//
// Nothing can stop the code of such a run, which goes on where it was if its answer comes after all. By
// then the lock is another's. So whatever sends money or a parcel, or writes what an order's refunds
// are, asks first whether its run still has its locks (`assertHeld`).

const MINUTE_MS = 60_000

/**
 * Longer than any run takes that is going on: a Cancel order beside a Razorpay that never answers needs
 * two minutes at most, and a Create shipment whose every call is answered at its second try needs four.
 */
let longestRunMs = 5 * MINUTE_MS
let longestJobMs = 15 * MINUTE_MS

/** How long a job's run may take, which takes the locks of one order after another. */
export const longestJob = (): number => longestJobMs

/** Has a test's runs end sooner, and answers the function that puts it back. */
export function overrideLongestRun(ms: number): () => void {
  const previous = longestRunMs
  longestRunMs = ms
  return () => {
    longestRunMs = previous
  }
}

/** The same for a job's runs. */
export function overrideLongestJob(ms: number): () => void {
  const previous = longestJobMs
  longestJobMs = ms
  return () => {
    longestJobMs = previous
  }
}

/** What a run throws, and whoever waits for it hears, once it was given up. */
class GivenUp extends Error {
  constructor() {
    super(
      "given up: the database or a service stopped answering, and other runs waited for its lock"
    )
    this.name = "GivenUp"
  }
}

/** Whether an error, or a workflow's plain copy of one, says that its run was given up. */
export const isGivenUp = (error: unknown): boolean =>
  (error as { name?: unknown } | null)?.name === "GivenUp"

/** A run's hold of its lock, inside that of whatever run it is a part of. */
type Lease = { over: boolean; readonly signal?: AbortSignal; readonly outer?: Lease }
const leases = new AsyncLocalStorage<Lease>()

/** Whether this run still has its locks. One that was given up, or whose lock went to another, hasn't. */
export function isHeld(): boolean {
  for (let lease = leases.getStore(); lease; lease = lease.outer) {
    if (lease.over || lease.signal?.aborted) return false
  }
  return true
}

/** Throws in a run that was given up, or whose lock went to another. Outside of any it does nothing. */
export function assertHeld(): void {
  if (!isHeld()) throw new GivenUp()
}

/** Runs a job that holds a lock, and gives it up when it takes too long. `signal` says that the lock was lost. */
export async function untilItsEnd<Answer>(
  job: () => Promise<Answer>,
  { signal, longestMs = longestRunMs }: Readonly<{ signal?: AbortSignal; longestMs?: number }> = {}
): Promise<Answer> {
  const lease: Lease = { over: false, signal, outer: leases.getStore() }
  let timer: NodeJS.Timeout | undefined
  const end = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      lease.over = true
      reject(new GivenUp())
    }, longestMs)
    timer.unref()
  })
  try {
    return await Promise.race([leases.run(lease, job), end])
  } finally {
    clearTimeout(timer)
  }
}
