import { spawn } from "node:child_process"
import { randomInt } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:net"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { fakesOrigin } from "./fakes"
import { eventually } from "./ses"

// A second backend, in a process of its own, for a test to stop or kill as a release or a crash does
// (ADR 0164). It is the store's own code under Medusa's own `start`, on this Jest worker's Postgres
// and Redis. It runs the events and the scheduled jobs and answers /health. It has no other route,
// and no Admin, which would need a build that the backend's tests don't make.

/** Medusa's command, which Node runs with no npm or shell in between, so a signal reaches Medusa. */
export const MEDUSA = path.join(
  path.dirname(require.resolve("@medusajs/cli/package.json")),
  "cli.js"
)
const END_WITH_PARENT = pathToFileURL(path.join(__dirname, "end-with-parent.mjs")).href

/** A start takes about 6 seconds here. A busy runner gets this long. */
const START_MS = 120_000

// The fetch of the test's process, kept as this file loads (helpers/ses.ts says why).
const realFetch = globalThis.fetch

/**
 * What a process beside the test's own reads as its settings: the suite's database, this worker's
 * Redis and the fakes service. It is Jest's own process.env, named on purpose. Without `env` a child
 * gets the one that Jest was started with, whose REDIS_URL is your own backend's database, and none
 * of what setup.js sets.
 */
export const settingsBeside = (databaseUrl: string) => ({
  ...process.env,
  NODE_OPTIONS: "",
  LOG_LEVEL: "info",
  DATABASE_URL: databaseUrl,
  MEDUSA_DISABLE_TELEMETRY: "true",
  // Razorpay's stand-in answers inside the test's process alone (helpers/razorpay.ts).
  RAZORPAY_API_BASE_URL: new URL("/razorpay", fakesOrigin()).href,
})

export type Backend = Readonly<{
  /** Sends its process a signal: SIGTERM as a release does, SIGKILL as a crash ends it. */
  signal: (signal: NodeJS.Signals) => void
  /** Whether it takes requests. */
  answers: () => Promise<boolean>
  /** Waits until its process has gone: the code it exited with, or the signal that ended it. */
  gone: () => Promise<Readonly<{ code: number | null; signal: NodeJS.Signals | null }>>
}>

/** Every backend a test started whose process hasn't gone. */
const running = new Set<Backend>()

/** Starts a second backend on the suite's database, and waits until it takes requests. */
export async function startBackend(databaseUrl: string): Promise<Backend> {
  const port = await freePort()
  const child = spawn(process.execPath, ["--import", END_WITH_PARENT, MEDUSA, "start"], {
    env: {
      ...settingsBeside(databaseUrl),
      PORT: String(port),
      MEDUSA_WORKER_MODE: "worker",
    },
  })
  let log = ""
  for (const output of [child.stdout, child.stderr]) {
    output.setEncoding("utf8").on("data", (text: string) => {
      log = (log + text).slice(-4_000)
    })
  }
  let over = false
  const backend: Backend = {
    signal: (signal) => void child.kill(signal),
    answers: () =>
      realFetch(`http://127.0.0.1:${port}/health`).then(
        ({ ok }) => ok,
        () => false
      ),
    gone: () => end,
  }
  running.add(backend)
  const end = once(child, "exit").then(([code, signal]) => {
    over = true
    running.delete(backend)
    return { code, signal }
  })
  const upOrOver = eventually(async () => over || (await backend.answers()), START_MS)
  const up = await upOrOver.then(
    () => !over,
    () => false
  )
  if (!up) throw new Error(`the second backend didn't start. The end of its log:\n${log}`)
  return backend
}

/**
 * Kills every backend that a test started and left running, and waits until each has gone. A suite
 * calls it after each case, so a case that fails or runs out of time leaves no process behind.
 */
export async function killBackends(): Promise<void> {
  const left = [...running]
  for (const backend of left) backend.signal("SIGKILL")
  await Promise.all(left.map((backend) => backend.gone()))
}

/**
 * A port that nothing listens on. It is below those Linux and macOS give out by themselves, from
 * 32768 on, so no connection takes it while the backend starts.
 */
async function freePort(): Promise<number> {
  const port = randomInt(20_000, 30_000)
  const server = createServer().listen(port, "127.0.0.1")
  try {
    await once(server, "listening")
    return port
  } catch {
    return await freePort()
  } finally {
    server.close()
  }
}
