import { readdirSync } from "node:fs"
import path from "node:path"

import { logger } from "@medusajs/framework/logger"

import { lookAfterJobs } from "../job-schedules"
import { JOBS } from "../jobs"
import { captureError } from "../sentry"

// The timer that `medusa start` begins (ADR 0211), with nothing but the process itself to go by: Redis
// doesn't answer here. What it finds in a Redis that does is in events-and-locks.spec.ts.

const mockAway = () => Promise.reject(new Error("Connection is closed."))
jest.mock("../redis", () => ({
  redisClient: () => ({ mget: mockAway, set: mockAway, zmscore: mockAway }),
}))
jest.mock("../sentry", () => ({ captureError: jest.fn() }))
// Medusa's own list of what is scheduled, of which a unit test has none.
jest.mock("@medusajs/framework/orchestration", () => ({
  WorkflowManager: {
    getWorkflows: () => new Map([["job-x", { id: "job-x", options: { schedule: "* * * * *" } }]]),
  },
}))

const MINUTE_MS = 60_000
const told = () => jest.mocked(captureError).mock.calls.map(([why, { job }]) => [job, why])
const silentSince = (time: string) =>
  ["finish-follow-ups", "reconcile-payment-attempts"].map((job) => [
    job,
    `No run of it has ended since 26\u00a0December 2026, ${time}. Redis doesn't answer, and no job starts without it`,
  ])

beforeEach(() => {
  jest.useFakeTimers({ now: new Date("2026-12-26T04:30:00Z") })
  jest.spyOn(logger, "warn").mockReturnValue(undefined as never)
  jest.spyOn(logger, "error").mockReturnValue(undefined as never)
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  jest.mocked(captureError).mockClear()
})

it("tells of both jobs once a day while Redis doesn't answer, from a quarter of an hour on", async () => {
  lookAfterJobs()
  await jest.advanceTimersByTimeAsync(15 * MINUTE_MS)
  expect(told()).toEqual([])
  await jest.advanceTimersByTimeAsync(MINUTE_MS)
  expect(told()).toEqual(silentSince("10 am"))
  await jest.advanceTimersByTimeAsync(23 * 60 * MINUTE_MS)
  expect(told()).toHaveLength(2)
  await jest.advanceTimersByTimeAsync(60 * MINUTE_MS)
  expect(told()).toHaveLength(4)
})

it("tells of none as a machine wakes that stood still for hours, and counts from then on", async () => {
  lookAfterJobs()
  await jest.advanceTimersByTimeAsync(5 * MINUTE_MS)
  jest.setSystemTime(new Date("2026-12-26T09:30:00Z"))
  await jest.advanceTimersByTimeAsync(15 * MINUTE_MS)
  expect(told()).toEqual([])
  await jest.advanceTimersByTimeAsync(MINUTE_MS)
  expect(told()).toEqual(silentSince("3 pm"))
})

it("counts from the moment that the machine's clock was set back, since no job runs until the time that its schedule had", async () => {
  lookAfterJobs()
  await jest.advanceTimersByTimeAsync(5 * MINUTE_MS)
  jest.setSystemTime(new Date("2026-12-25T23:30:00Z"))
  await jest.advanceTimersByTimeAsync(15 * MINUTE_MS)
  expect(told()).toEqual([])
  await jest.advanceTimersByTimeAsync(MINUTE_MS)
  expect(told()).toEqual(silentSince("5 am"))
})

it("knows every job of the store, and how often its schedule runs it", () => {
  const folder = path.join(__dirname, "../../jobs")
  const everyMinutes = readdirSync(folder).map((file) => {
    // setup.js has stand-ins for the jobs, so the real files are read past them.
    const { config } = jest.requireActual<{ config: { name: string; schedule: string } }>(
      path.join(folder, file)
    )
    return [config.name, Number(/^\d+ \S+\/(\d+) \* \* \* \*$/.exec(config.schedule)?.[1])]
  })
  expect(Object.fromEntries(everyMinutes)).toEqual(JOBS)
})
