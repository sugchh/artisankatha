import { execFileSync } from "node:child_process"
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
import lockingRedis from "@medusajs/medusa/locking-redis"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { redisClient } from "../../src/lib/redis"
import { EVENTS_QUEUE, eventsHaveRun, tryAgainNow } from "../helpers/events"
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

/** The locks as another process takes them: Medusa's own provider on a connection of its own. */
async function otherProcessLocks(): Promise<{
  locks: Pick<ILockingModule, "execute">
  close: () => Promise<void>
}> {
  const container = createMedusaContainer()
  container.register({ logger: asValue(logger) })
  const options = { redisUrl: process.env.REDIS_URL }
  for (const load of lockingRedis.loaders ?? [])
    await load({ container, options, moduleOptions: {} })
  const [Provider] = lockingRedis.services
  const provider = new Provider!(container.cradle, options)
  return { locks: provider, close: () => provider.shutdown() }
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
  testSuite: ({ getContainer }) => {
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

      it("lets two processes that take the same lock run one after the other", async () => {
        const server = container.resolve(Modules.LOCKING)
        const script = await otherProcessLocks()
        try {
          for (const [first, second] of [
            [server, script.locks],
            [script.locks, server],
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
    })
  },
})
