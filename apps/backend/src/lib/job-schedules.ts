import { logger } from "@medusajs/framework/logger"
import { WorkflowManager } from "@medusajs/framework/orchestration"

import { causeOf } from "./errors"
import { watchForSilence } from "./jobs"
import { redisClient } from "./redis"
import { reportFailure } from "./report"

// The schedules of the store's jobs, kept (ADR 0193). Medusa writes them into Redis as the backend
// starts, and nothing writes them again (2.23.1). A Redis that was emptied or replaced under a
// running backend has none, so both jobs would stop until the next restart, and with them what makes
// up for the events that were lost. So the backend looks for each schedule while it runs, and writes
// a lost one by the call that Medusa makes itself. Only a lost one: written in the moment that a run
// is due, a schedule would take that run away.
//
// A schedule's next run has one id in Redis, whoever writes it, so two backends that write it at once
// make one run. A process that runs no jobs, such as a script, knows of no schedule.

/** How often a backend looks. */
const LOOK_EVERY_MS = 30_000

/** Where Medusa's workflow engine keeps when each job runs next, by the schedule's name. */
const NEXT_RUNS = "bull:medusa-workflows-jobs:repeat"

type ScheduledWorkflow = Readonly<{ id: string; options: Readonly<{ schedule?: unknown }> }>

/** Schedules each job again that Redis no longer knows of: their names. */
export async function scheduleLostJobs(): Promise<string[]> {
  const workflows = [...WorkflowManager.getWorkflows().values()] as ScheduledWorkflow[]
  const scheduled = workflows.filter(({ options }) => options.schedule)
  if (scheduled.length === 0) return []
  const names = scheduled.map(({ id }) => `schedule_${id}`)
  const nextRuns = await redisClient().zmscore(NEXT_RUNS, ...names)
  const lost = scheduled.filter((_, index) => nextRuns[index] === null)
  for (const workflow of lost) await WorkflowManager.scheduler.scheduleWorkflow(workflow)
  return lost.map(({ id }) => id)
}

/**
 * Looks from now on, for as long as the process runs. It tells the operator of schedules that were lost, and
 * of a job that has ended no run lately, whatever stopped it (jobs.ts, ADR 0211). Neither look waits for
 * the other: a Redis that is away stops the first.
 */
export function lookAfterJobs(): void {
  const schedules = async () => {
    const lost = await scheduleLostJobs()
    if (lost.length === 0) return
    const why = "Redis was emptied while the backend ran: its jobs are scheduled again"
    reportFailure(logger, "redis_emptied", { jobs: lost.join() }, why)
  }
  const runs = watchForSilence()
  // A Redis that is away is no emptied one: the next look asks again.
  const failed = (what: string) => (cause: unknown) =>
    logger.warn(`the jobs' ${what} weren't looked at: ${causeOf(cause)}`)
  setInterval(() => {
    void schedules().catch(failed("schedules"))
    void runs().catch(failed("runs"))
  }, LOOK_EVERY_MS).unref()
}
