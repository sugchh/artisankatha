import { formatFullDate, formatISTTime, istDate } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { now } from "./clock"
import { isHeld, longestJob } from "./lease"
import { runUnderLock } from "./locks"
import { redisClient } from "./redis"
import { reportFailure } from "./report"

// The store's two jobs as jobs: one run at a time, when the last one ended, and a look at whether one has
// ended lately (ADR 0211). A run that hangs, or that nothing starts, fails nowhere, so nothing else would tell
// of it. The look is no job itself: the timer in job-schedules.ts takes it. It needs neither the database
// nor Redis to tell, since either can be what stopped the job.
//
// Three things don't read as a job that stopped. The time counts from the backend's own start, so not the
// hours that it was off. It counts anew once the whole process stood still, as on a laptop that slept. And
// a time that Redis has lost reads as now.
//
// A clock that is set back does stop them: the next runs wait in Redis for the time that it had. So the time
// counts anew there too, and an end that is still to come by the clock says nothing.

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS
/**
 * The timer looks every 30 seconds, so this long after its last look the whole backend stood still, or its
 * clock was set. This long before it, the clock was set back.
 */
const CLOCK_MOVED_MS = 2 * MINUTE_MS

/** The store's jobs, each with the minutes from one run to the next, as its schedule has them (src/jobs). */
export const JOBS = { "finish-follow-ups": 5, "reconcile-payment-attempts": 2 } as const
/** A job has stopped once its last run ended more than so many times its interval ago, and minutes. */
const INTERVALS = 3
const LEAST_MINUTES = 15

export type JobName = keyof typeof JOBS
const NAMES = Object.keys(JOBS) as JobName[]

/** Where Redis keeps when a job's last run ended, and when the operator was last told that it had stopped. */
const endedKey = (name: JobName) => `job-ended:${name}`
const toldKey = (name: JobName) => `job-silent-told:${name}`

/**
 * One run of a scheduled job, under a lock of the job's name: Medusa may start a run while another
 * goes on. Answers what the run did, or null when it left the work to the run that holds the lock. It
 * writes down when the run ended, also when it failed: that is reported by itself. A run that had no lock
 * did nothing, and one that was given up counts for nothing, also when its answer comes after all.
 */
export async function runJob<Answer>(
  container: MedusaContainer,
  name: JobName,
  job: () => Promise<Answer>
): Promise<Answer | null> {
  // A second run leaves after a second. A process that dies frees the lock within 2 minutes.
  const times = { timeout: 1, expire: 120, longestMs: longestJob() }
  const run = await runUnderLock(container, name, times, async () => {
    try {
      return await job()
    } finally {
      if (isHeld()) await writeEnd(name)
    }
  })
  if (!run.held) return run.answer
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info(`${name} skipped: another run holds the lock`)
  return null
}

/** A Redis that doesn't take it fails no run. The next run writes its own. */
async function writeEnd(name: JobName): Promise<void> {
  await redisClient()
    .set(endedKey(name), now().toISOString())
    .catch(() => {})
}

/** What a look remembers of a job, for the next one and for when Redis doesn't answer, in milliseconds. */
type Remembered = {
  /** When its last run ended, as Redis last had it. */
  ended?: number
  /** When Redis was found to have forgotten that. */
  forgotten?: number
  told?: number
}

/**
 * Answers a look at whether a job has ended a run lately, for a timer to take while the backend runs. It tells
 * the operator of each job that hasn't, once a day until it runs, and answers their names.
 */
export function watchForSilence(): () => Promise<JobName[]> {
  let runsSince = now().getTime()
  let lookedAt = Date.now()
  const jobs = new Map(NAMES.map((name): [JobName, Remembered] => [name, {}]))

  return async () => {
    const kept = await readKept()
    const at = now().getTime()
    if (Math.abs(Date.now() - lookedAt) > CLOCK_MOVED_MS) runsSince = at
    lookedAt = Date.now()

    const silent: JobName[] = []
    for (const [name, job] of jobs) {
      if (kept) remember(job, kept[name], at)
      const last = job.ended ?? job.forgotten ?? 0
      const since = last > at + CLOCK_MOVED_MS ? runsSince : Math.max(runsSince, last)
      if (at - since <= Math.max(INTERVALS * JOBS[name], LEAST_MINUTES) * MINUTE_MS) continue
      if (job.told !== undefined && at - job.told < DAY_MS) continue
      job.told = at
      tell(name, new Date(since), kept !== null)
      await redisClient()
        .set(toldKey(name), new Date(at).toISOString(), "PX", DAY_MS)
        .catch(() => {})
      silent.push(name)
    }
    return silent
  }
}

type Kept = Readonly<{ ended?: number; told?: number }>

/** What Redis has of each job, or null when it doesn't answer. */
async function readKept(): Promise<Record<JobName, Kept> | null> {
  const keys = NAMES.flatMap((name) => [endedKey(name), toldKey(name)])
  const kept = await redisClient()
    .mget(keys)
    .catch(() => null)
  if (!kept) return null
  const time = (index: number) => (kept[index] ? Date.parse(kept[index]) : undefined)
  const each = NAMES.map((name, n) => [name, { ended: time(2 * n), told: time(2 * n + 1) }])
  return Object.fromEntries(each) as Record<JobName, Kept>
}

/** Brings what is remembered of a job up to what Redis has. */
function remember(job: Remembered, { ended, told }: Kept, at: number): void {
  // Redis only forgets when it is emptied. The job counts from then on, as from a start.
  if (ended === undefined && job.ended !== undefined) job.forgotten = at
  job.ended = ended
  // Another backend may have told, or this one before it was restarted.
  job.told = Math.max(job.told ?? 0, told ?? 0) || undefined
  // It has run since, so the next time that it stops is another.
  if (ended !== undefined && job.told !== undefined && ended > job.told) job.told = undefined
}

function tell(name: JobName, since: Date, redisAnswers: boolean): void {
  const when = `${formatFullDate(istDate(since))}, ${formatISTTime(since)}`
  const why = redisAnswers ? "" : ". Redis doesn't answer, and no job starts without it"
  reportFailure(logger, "job_silent", { job: name }, `No run of it has ended since ${when}${why}`)
}
