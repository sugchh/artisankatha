import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"

import { asValue } from "@medusajs/framework/awilix"
import { logger } from "@medusajs/framework/logger"
import { WorkflowManager } from "@medusajs/framework/orchestration"
import type { ILockingModule, MedusaContainer } from "@medusajs/framework/types"
import { createMedusaContainer, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { scheduleLostJobs } from "../../src/lib/job-schedules"
import { watchForSilence } from "../../src/lib/jobs"
import { overrideLongestJob } from "../../src/lib/lease"
import { runUnderLock } from "../../src/lib/locks"
import { runReconciler } from "../../src/lib/reconcile-attempts"
import { redisClient } from "../../src/lib/redis"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import lockingProvider from "../../src/modules/locking"
import { EVENTS_QUEUE, eventsHaveRun, tryAgainNow } from "../helpers/events"
import { holdLock } from "../helpers/locks"
import { recordSentry } from "../helpers/sentry"
import { eventually } from "../helpers/ses"
import { emptyWorkerRedis } from "../helpers/worker-redis"

jest.setTimeout(180_000)

// The backend keeps its events, its workflows' state and its locks in Redis (ADR 0164), and so do
// its tests. The seam is the booted backend's own event bus and locking module, and the Redis
// database of this Jest worker that they use.

// What the file before this one on the worker could leave: written as this file loads, before any
// hook runs.
const LEFT_BEHIND = "left-by-the-file-before"
execFileSync(
  process.execPath,
  [
    "-e",
    `const redis = new (require("ioredis"))(process.env.REDIS_URL)
     redis.set(process.argv[1], "1").then(() => redis.quit())`,
    LEFT_BEHIND,
  ],
  // Jest's own process.env, where setup.js names this worker's database: a child inherits another.
  { env: process.env }
)

const DAY_MS = 24 * 60 * 60 * 1000

/** The backend's warnings from its start on: the runner starts it in a hook, after this line. */
const warnings = jest.spyOn(logger, "warn")

/** Moves this process's clock ahead, the event bus's too, and answers what puts it back. */
function aheadBy(ms: number): () => void {
  const realNow = Date.now
  const clock = jest.spyOn(Date, "now").mockImplementation(() => realNow() + ms)
  return () => clock.mockRestore()
}

/** The numbers of the ended events of a name that Redis still holds, from the lowest. */
async function endedIn(redis: ReturnType<typeof redisClient>, name: string): Promise<number[]> {
  const numbers: number[] = []
  let cursor = "0"
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", `${EVENTS_QUEUE}:*`, "COUNT", 1000)
    cursor = next
    const reads = redis.pipeline()
    for (const key of keys) reads.hmget(key, "name", "data", "finishedOn")
    for (const [, fields] of (await reads.exec()) ?? []) {
      const [event, data, ended] = (fields ?? []) as (string | null)[]
      if (event === name && data && ended) numbers.push(JSON.parse(data).data.n)
    }
  } while (cursor !== "0")
  return numbers.sort((a, b) => a - b)
}

/** Schedules a job for every second, as Medusa schedules the store's own: a workflow of one step. */
function everySecond(name: string, job: () => Promise<void>): void {
  const step = createStep(`${name}-step`, async () => {
    await job()
    return new StepResponse(null)
  })
  createWorkflow({ name, schedule: { interval: 1000 } }, () => new WorkflowResponse(step()))
}

/** The locks as another process takes them: the store's own provider on a connection of its own. */
async function otherProcessLocks(): Promise<{
  locks: Pick<ILockingModule, "execute">
  close: () => Promise<void>
}> {
  const container = createMedusaContainer()
  container.register({ logger: asValue(logger) })
  const options = { redisUrl: process.env.REDIS_URL }
  for (const load of lockingProvider.loaders ?? [])
    await load({ container, options, moduleOptions: {} })
  const [Provider] = lockingProvider.services
  const provider = new Provider!(container.cradle, options)
  return { locks: provider, close: () => provider.shutdown() }
}

/** Names of keys that no other case uses, in the order of the alphabet. */
const newKeys = <N extends number>(count: N) => {
  const id = randomUUID()
  return Array.from({ length: count }, (_, n) => `test:${id}:${n}`) as string[] & { length: N }
}

describe("a worker's Redis database", () => {
  it("is empty as a test file starts, whatever the file before left", async () => {
    expect(await redisClient().exists(LEFT_BEHIND)).toBe(0)
  })

  it("is the only one a test file empties", async () => {
    // Port 9 answers nothing, so a refusal that broke would fail here and empty nothing.
    const own = 1 + Number(process.env.JEST_WORKER_ID)
    for (const other of ["", "/", "/0", "/1", `/${own + 1}`]) {
      await expect(emptyWorkerRedis(`redis://127.0.0.1:9${other}`)).rejects.toThrow(/^not emptied/)
    }
    await expect(emptyWorkerRedis(undefined)).rejects.toThrow(/^not emptied/)
  })
})

medusaIntegrationTestRunner({
  moduleName: "events-and-locks",
  testSuite: ({ api, getContainer }) => {
    describe("events and locks in Redis", () => {
      let container: MedusaContainer

      beforeAll(() => {
        container = getContainer()
      })

      it("starts with no warning that the events are kept in memory", () => {
        expect(warnings.mock.calls.flat().map(String)).not.toContainEqual(
          expect.stringContaining("Local Event Bus installed")
        )
      })

      it("runs up to 10 events at once, and the rest as those end", async () => {
        const bus = container.resolve(Modules.EVENT_BUS)
        let open: () => void = () => {}
        const gate = new Promise<void>((resolve) => {
          open = resolve
        })
        let started = 0
        let ended = 0
        const hold = async () => {
          started += 1
          await gate
          ended += 1
        }
        bus.subscribe("test.held", hold, { subscriberId: "test-held" })
        try {
          const events = Array.from({ length: 12 }, (_, n) => ({ name: "test.held", data: { n } }))
          await bus.emit(events)
          await eventually(async () => started >= 10)
          // Time for an eleventh to start, if the bus let it.
          await sleep(500)
          expect({ started, ended }).toEqual({ started: 10, ended: 0 })
          open()
          await eventsHaveRun()
          expect(ended).toBe(12)
        } finally {
          open()
          bus.unsubscribe("test.held", hold, { subscriberId: "test-held" })
        }
      })

      it("tries an event again 7 times, a minute after it fails and then twice as long each time, and runs only what failed", async () => {
        const bus = container.resolve(Modules.EVENT_BUS)
        const ran = { fails: 0, goes: 0 }
        const fails = async () => {
          ran.fails += 1
          throw new Error("made to fail")
        }
        const goes = async () => {
          ran.goes += 1
        }
        bus.subscribe("test.tried", fails, { subscriberId: "test-fails" })
        bus.subscribe("test.tried", goes, { subscriberId: "test-goes" })
        try {
          await bus.emit({ name: "test.tried", data: { n: 1 } })
          const waits: number[] = []
          while (waits.length < 7) waits.push(await tryAgainNow(container, "test.tried", { n: 1 }))
          expect(waits.map((ms) => ms / 60_000)).toEqual([1, 2, 4, 8, 16, 32, 64])
          await eventually(
            async () => (await endedIn(redisClient(), "test.tried")).length === 1,
            30_000
          )
          expect(ran).toEqual({ fails: 8, goes: 1 })
        } finally {
          bus.unsubscribe("test.tried", fails, { subscriberId: "test-fails" })
          bus.unsubscribe("test.tried", goes, { subscriberId: "test-goes" })
        }
      })

      it("forgets an event that failed for good after a week, or once 1,000 newer ones have failed", async () => {
        const bus = container.resolve(Modules.EVENT_BUS)
        const redis = redisClient()
        const fail = async () => {
          throw new Error("made to fail")
        }
        const failing = async (numbers: number[], kept: number[]) => {
          // The bus fails an event for good only when it had a try to spend, so each has two, with
          // no wait between them.
          const events = numbers.map((n) => ({ name: "test.failing", data: { n } }))
          await bus.emit(events, { attempts: 2, backoff: 0 })
          await eventually(
            async () =>
              JSON.stringify(await endedIn(redis, "test.failing")) === JSON.stringify(kept),
            30_000
          )
        }
        bus.subscribe("test.failing", fail, { subscriberId: "test-failing" })
        let putBack = () => {}
        try {
          await failing([1], [1])
          putBack = aheadBy(6 * DAY_MS)
          await failing([2], [1, 2])
          putBack()
          putBack = aheadBy(8 * DAY_MS)
          await failing([3], [2, 3])
          const thousand = Array.from({ length: 1000 }, (_, n) => 4 + n)
          await failing(thousand, thousand)
        } finally {
          putBack()
          bus.unsubscribe("test.failing", fail, { subscriberId: "test-failing" })
        }
      })

      it("runs a scheduled job beside a long one, whose own lock keeps it to one run", async () => {
        const locking = container.resolve(Modules.LOCKING)
        let finish: () => void = () => {}
        const gate = new Promise<void>((resolve) => {
          finish = resolve
        })
        const ran = { "test-long-job": 0, "test-short-job": 0 }
        let started = 0
        // As the reconciler runs: a tick that comes while a run holds its lock leaves it alone.
        const long = async () => {
          ran["test-long-job"] += 1
          const work = async () => {
            started += 1
            await gate
          }
          await locking.execute("test-long-job", work, { timeout: 1, expire: 60 }).catch(() => {})
        }
        const short = async () => {
          ran["test-short-job"] += 1
        }
        try {
          everySecond("test-long-job", long)
          await eventually(async () => started === 1)
          everySecond("test-short-job", short)
          await eventually(async () => ran["test-short-job"] >= 2 && ran["test-long-job"] >= 2)
          expect(started).toBe(1)
        } finally {
          finish()
          for (const name of Object.keys(ran)) WorkflowManager.unregister(name)
        }
      })

      it("runs its jobs every five and every two minutes, and starts neither in the first seconds of a minute, when Razorpay is busiest", async () => {
        // When each runs next, as Medusa's workflow engine keeps it (src/lib/job-schedules.ts).
        const next = async (job: string) => {
          const at = await redisClient().zscore("bull:medusa-workflows-jobs:repeat", job)
          return Number(at) / 1000
        }
        expect((await next("schedule_job-finish-follow-ups")) % 300).toBe(3 * 60 + 20)
        expect((await next("schedule_job-reconcile-payment-attempts")) % 120).toBe(40)
      })

      it("schedules its jobs again once Redis was emptied under it, each once though two backends see to it", async () => {
        const jobs = [
          "job-finish-follow-ups",
          "job-reconcile-payment-attempts",
          "test-every-second",
        ]
        let ran = 0
        try {
          everySecond("test-every-second", async () => {
            ran += 1
          })
          await eventually(async () => ran > 0)
          expect(await scheduleLostJobs()).toEqual([])

          await emptyWorkerRedis(process.env.REDIS_URL)
          // A run that had begun ends.
          await sleep(500)
          const before = ran
          await sleep(2_500)
          expect(ran).toBe(before)

          const seenTo = await Promise.all([scheduleLostJobs(), scheduleLostJobs()])
          expect([...new Set(seenTo.flat())].sort()).toEqual(jobs)
          expect(await scheduleLostJobs()).toEqual([])
          await sleep(4_000)
          expect(ran - before).toBeGreaterThanOrEqual(2)
          expect(ran - before).toBeLessThanOrEqual(4)
        } finally {
          WorkflowManager.unregister("test-every-second")
        }
      })

      it("lets two processes that take the same lock run one after the other", async () => {
        const backend = container.resolve(Modules.LOCKING)
        const script = await otherProcessLocks()
        try {
          for (const [first, second] of [
            [backend, script.locks],
            [script.locks, backend],
          ] as const) {
            const steps: string[] = []
            const job = (who: string) => async () => {
              steps.push(`${who} starts`)
              await sleep(400)
              steps.push(`${who} ends`)
            }
            const running = first.execute("test-lock", job("the first"))
            await eventually(async () => steps.length > 0)
            await Promise.all([running, second.execute("test-lock", job("the second"))])
            expect(steps).toEqual([
              "the first starts",
              "the first ends",
              "the second starts",
              "the second ends",
            ])
          }
        } finally {
          await script.close()
        }
      })

      it("keeps a run's lock for as long as its job lasts, and tells a second run that it is held", async () => {
        const [key] = newKeys(1)
        // The lock lasts 1 second unless it is renewed.
        const run = (job: () => Promise<string>) =>
          runUnderLock(container, key, { timeout: 1, expire: 1 }, job)
        const first = run(async () => {
          await sleep(3_500)
          return "the first's answer"
        })
        await sleep(2_000)
        expect(await run(async () => "the second's answer")).toEqual({ held: true })
        expect(await first).toEqual({ held: false, answer: "the first's answer" })
        expect(await run(async () => "the third's answer")).toEqual({
          held: false,
          answer: "the third's answer",
        })
      })
    })

    // The backend looks every 30 seconds whether a job has ended a run lately (ADR 0211). The store's own
    // clock moves here, and the two jobs run as their schedules start them.
    describe("a job that has stopped", () => {
      const RECONCILER = "reconcile-payment-attempts"
      const FOLLOW_UPS = "finish-follow-ups"
      const BOTH = [FOLLOW_UPS, RECONCILER]
      const MINUTE_MS = 60_000
      let container: MedusaContainer
      let sentry: ReturnType<typeof recordSentry>
      let offset = 0
      let restoreClock = () => {}
      const later = (ms: number) => void (offset += ms)

      beforeAll(() => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
      })
      // No run of either job has ever ended.
      beforeEach(async () => {
        offset = 0
        sentry = recordSentry()
        await emptyWorkerRedis(process.env.REDIS_URL)
      })
      afterEach(() => sentry.close())
      afterAll(() => restoreClock())

      const runBoth = () => Promise.all([runFollowUpJob(container), runReconciler(container)])
      /** Whose list of attempts both jobs read. */
      const checkout = () => container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)

      it("since its run never ends is told once a day, each time in an issue of its own, until a run ends, and /health answers as before", async () => {
        const giveUpSoon = overrideLongestJob(200)
        const look = watchForSilence()
        await runReconciler(container)
        // A read that isn't answered, as when Postgres ends a connection under it.
        let answer = () => {}
        const hung = jest.spyOn(checkout(), "listPaymentAttempts").mockImplementation(
          () =>
            new Promise((done) => {
              answer = () => done([])
            })
        )
        try {
          const givenUp = () => expect(runReconciler(container)).rejects.toThrow(/^given up/)
          later(13 * MINUTE_MS)
          await givenUp()
          // Each of its two reads is answered after all, and the run goes on to its end.
          for (let reads = 0; reads < 2; reads += 1) {
            answer()
            await sleep(100)
          }
          expect(await look()).not.toContain(RECONCILER)
          later(3 * MINUTE_MS)
          expect(await look()).toContain(RECONCILER)
          expect((await api.get("/health")).status).toBe(200)
          later(23 * 60 * MINUTE_MS)
          await givenUp()
          expect(await look()).not.toContain(RECONCILER)
          later(61 * MINUTE_MS)
          expect(await look()).toContain(RECONCILER)
        } finally {
          giveUpSoon()
          hung.mockRestore()
        }
        const told = await sentry.reported(RECONCILER, "job")
        expect(told.map(({ label }) => label)).toEqual(["job_silent", "job_silent"])
        expect(new Set(await sentry.issuesOf(RECONCILER, "job")).size).toBe(2)

        await runReconciler(container)
        expect(await look()).not.toContain(RECONCILER)
        // It runs again, and stops again on the same day.
        later(16 * MINUTE_MS)
        expect(await look()).toContain(RECONCILER)
      })

      it("since nothing starts it is told once the backend has been up for 15 minutes, whichever job it is", async () => {
        const look = watchForSilence()
        later(14 * MINUTE_MS)
        expect(await look()).toEqual([])
        later(2 * MINUTE_MS)
        expect(await look()).toEqual(BOTH)
        expect(await look()).toEqual([])
        for (const job of BOTH) {
          expect(await sentry.reported(job, "job")).toEqual([
            {
              label: "job_silent",
              value: expect.stringMatching(/^No run of it has ended since \d+\s\w+ \d{4}, \d/),
            },
          ])
        }
      })

      it("is told though its runs go on being skipped, and one whose every run fails isn't, since that is reported by itself", async () => {
        const look = watchForSilence()
        const letGo = await holdLock(container, FOLLOW_UPS)
        const fails = jest
          .spyOn(checkout(), "listPaymentAttempts")
          .mockRejectedValue(new Error("Connection terminated unexpectedly"))
        try {
          later(16 * MINUTE_MS)
          expect(await runFollowUpJob(container)).toBeNull()
          await expect(runReconciler(container)).rejects.toThrow("Connection terminated")
          expect(await look()).toEqual([FOLLOW_UPS])
        } finally {
          await letGo()
          fails.mockRestore()
        }
      })

      it("isn't told of as a backend starts again after a day away, and is when it doesn't run from then on", async () => {
        await runBoth()
        later(DAY_MS)
        const look = watchForSilence()
        expect(await look()).toEqual([])
        later(14 * MINUTE_MS)
        expect(await look()).toEqual([])
        later(2 * MINUTE_MS)
        expect(await look()).toEqual(BOTH)
      })

      it("is told though its last run ended by a clock that has been set back since", async () => {
        await runBoth()
        later(-5 * 60 * MINUTE_MS)
        const look = watchForSilence()
        later(14 * MINUTE_MS)
        expect(await look()).toEqual([])
        later(2 * MINUTE_MS)
        expect(await look()).toEqual(BOTH)
      })

      it("isn't told of again by a backend that was restarted, until a day has passed or it has run", async () => {
        await runBoth()
        const before = watchForSilence()
        later(16 * MINUTE_MS)
        expect(await before()).toEqual(BOTH)
        const after = watchForSilence()
        later(16 * MINUTE_MS)
        expect(await after()).toEqual([])
        await runFollowUpJob(container)
        later(16 * MINUTE_MS)
        expect(await after()).toEqual([FOLLOW_UPS])
        later(DAY_MS)
        expect(await after()).toEqual(BOTH)
      })

      it("isn't told of once Redis was emptied and forgot when it last ran, and is when it doesn't run from then on", async () => {
        const look = watchForSilence()
        later(60 * MINUTE_MS)
        await runBoth()
        later(14 * MINUTE_MS)
        expect(await look()).toEqual([])
        await emptyWorkerRedis(process.env.REDIS_URL)
        expect(await look()).toEqual([])
        later(14 * MINUTE_MS)
        expect(await look()).toEqual([])
        later(2 * MINUTE_MS)
        expect(await look()).toEqual(BOTH)
        // What Redis forgets now is that they were told of.
        await emptyWorkerRedis(process.env.REDIS_URL)
        later(16 * MINUTE_MS)
        expect(await look()).toEqual([])
      })
    })

    // Medusa's Redis provider asks for every key of a request at once and keeps those it got while
    // it waits for the rest. The store's own takes them in turn (ADR 0167).
    describe("a lock on several keys", () => {
      let container: MedusaContainer
      let locking: ILockingModule

      beforeAll(() => {
        container = getContainer()
        locking = container.resolve(Modules.LOCKING)
      })

      it("goes to every request in the end, whichever of the same keys they name and in whatever order", async () => {
        const [a, b, c] = newKeys(3)
        const letGo = await holdLock(container, b)
        let inside = 0
        const alone = async () => {
          inside += 1
          expect(inside).toBe(1)
          await sleep(20)
          inside -= 1
          return "done"
        }
        // The first has one key and waits for the other as that one comes free for the second.
        const first = locking.execute([a, b], alone)
        await sleep(800)
        await letGo()
        const second = locking.execute([c, b, a], alone)
        expect(await Promise.allSettled([first, second])).toEqual([
          { status: "fulfilled", value: "done" },
          { status: "fulfilled", value: "done" },
        ])
      })

      it("is waited for once, not once for each key, and a request that gives up keeps none", async () => {
        const [a, b] = newKeys(2)
        const letGoOfA = await holdLock(container, a)
        const letGoOfB = await holdLock(container, b)
        try {
          const ran = jest.fn(async () => {})
          const gaveUpAt = async (keys: string | string[]) => {
            const asking = locking.execute(keys, ran, { timeout: 1 })
            // The words that src/lib/locks.ts reads as "held", to the letter.
            await expect(asking).rejects.toMatchObject({ message: "Timed-out acquiring lock." })
            return performance.now()
          }
          const waits = Promise.all([gaveUpAt(b), gaveUpAt([a, b])])
          await sleep(400)
          await letGoOfA()
          const [forOne, forBoth] = await waits
          // It got the first key after 0.4 seconds: a wait of its own for the second ends that later.
          expect(Math.abs(forBoth - forOne)).toBeLessThan(300)
          expect(await locking.execute(a, async () => "free", { timeout: 2 })).toBe("free")
          expect(ran).not.toHaveBeenCalled()
        } finally {
          await letGoOfA()
          await letGoOfB()
        }
      })

      it("keeps each key for as long as the request waits and its job runs, and tells the job when one is lost", async () => {
        const [a, b] = newKeys(2)
        const taken = async (key: string) =>
          locking.execute(key, async () => false, { timeout: 1 }).catch(() => true)
        const letGoOfB = await holdLock(container, b)
        const seen: Record<string, unknown> = {}
        // The keys last 1 second unless they are renewed.
        const running = locking.execute(
          [a, b],
          async (signal) => {
            await sleep(1_500)
            seen.takenInTheJob = await Promise.all([taken(a), taken(b)])
            seen.lostBefore = signal?.aborted
            await redisClient().del(`medusa_lock:${a}`)
            await eventually(async () => signal?.aborted === true, 2_000)
          },
          { expire: 1 }
        )
        const outcome = running.catch((error) => error)
        await sleep(1_500)
        seen.takenInTheWait = await taken(a)
        await letGoOfB()
        expect(await outcome).toMatchObject({
          message: expect.stringContaining("Lost the lock for key(s)"),
        })
        expect(seen).toEqual({
          takenInTheWait: true,
          takenInTheJob: [true, true],
          lostBefore: false,
        })
      })

      it("taken by a workflow's step keeps none of the keys while one is busy, and has them all once it is free", async () => {
        const [a, b] = newKeys(2)
        const name = `test-takes-two-${randomUUID()}`
        const has = createStep(`${name}-has`, async () => {
          const busy = await Promise.all(
            [a, b].map((key) =>
              locking.acquire(key).then(
                () => false,
                () => true
              )
            )
          )
          return new StepResponse(busy)
        })
        const takesTwo = createWorkflow(name, () => {
          acquireLockStep({ key: [b, a], timeout: 5, ttl: 60 })
          const busy = has()
          releaseLockStep({ key: [b, a] })
          return new WorkflowResponse(busy)
        })
        const letGoOfB = await holdLock(container, b)
        try {
          const running = takesTwo(container).run()
          await sleep(500)
          expect(await locking.execute(a, async () => "free", { timeout: 2 })).toBe("free")
          await letGoOfB()
          expect((await running).result).toEqual([true, true])
          expect(await locking.execute([a, b], async () => "free", { timeout: 1 })).toBe("free")
        } finally {
          await letGoOfB()
          WorkflowManager.unregister(name)
        }
      })

      it("leaves an owner the keys it had when it asks for more and one is busy, and gives them again when none is", async () => {
        const [a, b, c] = newKeys(3)
        const ownerId = `test-${randomUUID()}`
        const taken = async (key: string) =>
          locking.acquire(key).then(
            () => false,
            () => true
          )
        await locking.acquire(b, { ownerId, expire: 60 })
        const letGoOfC = await holdLock(container, c)
        try {
          await expect(locking.acquire([a, b, c], { ownerId, expire: 60 })).rejects.toThrow(
            `Failed to acquire lock for key "${c}"`
          )
          expect(await locking.release(a, { ownerId })).toBe(false)
          expect(await taken(b)).toBe(true)
          await letGoOfC()
          await locking.acquire([a, b, c], { ownerId, expire: 60 })
          expect(await Promise.all([a, b, c].map(taken))).toEqual([true, true, true])
          expect(await locking.release([a, b, c])).toBe(false)
          expect(await locking.release([a, b, c], { ownerId })).toBe(true)
        } finally {
          await letGoOfC()
        }
      })
    })
  },
})
