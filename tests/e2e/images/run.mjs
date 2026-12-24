import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import net from "node:net"
import { constants } from "node:os"
import path from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"

// The image check (ADR 0162), as `npm run test:images` runs it on GitHub and on the Mac. It builds
// the three images a release builds, starts the store from them behind Caddy as a Compose project of
// its own (deploy/compose.images.yml), and runs the Caddy cases (caddy.spec.ts) and Admin's
// (images/admin.spec.ts) against it. Then it removes all it made but Docker's build cache: when it
// passes, when anything fails, and when it is interrupted. It pushes nothing, and touches no other
// project's containers.

const ROOT = path.join(import.meta.dirname, "../../..")
const PROJECT = "artisankatha-images"
/** The port Caddy publishes, on 127.0.0.1. The Mac's own store publishes it too. */
const PORT = 8080
/**
 * A run listens here until it ends, so a second one beside it stops at once: the two would share the
 * project's name, and one would remove the other's containers. A port is free again as soon as its
 * process ends, however it ends, so a killed run holds up nobody.
 */
const LOCK_PORT = 18080
/**
 * How long any command but a build may take. None took half a minute on the owner's Mac, and one that
 * hangs on GitHub still ends within the job's limit, with time to print the logs.
 */
const STEP_MINUTES = 5
/**
 * Holds the secrets' file and what Playwright writes. It is the same folder at every run, whatever
 * TMPDIR says, so a run finds and deletes what a killed one left.
 */
const FOLDER = "/tmp/artisankatha-images"
const ENV_FILE = path.join(FOLDER, ".env")

const say = (line) => console.log(`\n== ${line}`)

let secrets = []
/** A command's words without the run's secrets. */
const hide = (words) => secrets.reduce((rest, secret) => rest.replaceAll(secret, "[secret]"), words)

let running
let interrupted
/** Whether the run has ended and cleans up, which nothing interrupts. */
let cleaning = false
const stopIfInterrupted = () => {
  if (interrupted && !cleaning) throw new Error(`interrupted by ${interrupted}`)
}

/**
 * Runs a command to its end. "show" prints its words without the run's secrets, and "read" returns
 * what it wrote. "terminal" is for a build: it has the terminal, for its moving lines, and all the
 * time it needs. The command leads a process group of its own, so a Ctrl-C reaches this script alone,
 * which stops the command itself (below): a second Ctrl-C would otherwise stop the cleaning.
 */
async function run(how, command, args, { cwd = ROOT, env = process.env } = {}) {
  stopIfInterrupted()
  const output = how === "terminal" ? "inherit" : "pipe"
  const child = spawn(command, args, {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", output, output],
  })
  let written = ""
  const print = (stream, to) => createInterface(stream).on("line", (line) => to(hide(line)))
  if (how === "read") child.stdout.on("data", (chunk) => (written += chunk))
  if (how === "show") print(child.stdout, console.log)
  if (how !== "terminal") print(child.stderr, console.error)
  running = child
  let late = false
  const stopLate = () => {
    late = true
    stop()
  }
  const limit = how !== "terminal" && setTimeout(stopLate, STEP_MINUTES * 60_000)
  const ended = await new Promise((resolve, reject) => {
    child.on("error", reject)
    child.on("close", (code, signal) => resolve(code ?? signal))
  }).finally(() => {
    running = undefined
    clearTimeout(limit)
  })
  stopIfInterrupted()
  const words = `\`${[command, ...args].join(" ")}\``
  if (late) throw new Error(`${words} didn't end within ${STEP_MINUTES} minutes`)
  if (ended !== 0) throw new Error(`${words} ended with ${ended}`)
  return written
}

/**
 * Stops the command that runs now, if one does. Docker and Playwright each stop in their own time on
 * a Ctrl-C, and by force after 15 seconds.
 */
function stop() {
  const child = running
  const send = (name) => {
    if (running && running === child) process.kill(-child.pid, name)
  }
  send("SIGINT")
  setTimeout(() => send("SIGKILL"), 15_000).unref()
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (cleaning) return say("still cleaning up")
    if (interrupted) return
    interrupted = signal
    say(`${signal}: stopping`)
    stop()
  })
}
// A closed terminal takes the words away, and the cleaning goes on without them.
for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {})

// Compose takes the shell's value of a setting over the env file's. So Docker's commands get
// nothing of the shell's but what they need to run: no key you exported reaches the store, no
// COMPOSE_PROFILES starts another service, and no DOCKER_DEFAULT_PLATFORM builds for another chip.
const KEPT =
  /^(PATH|HOME|USER|TMPDIR|TERM|SSH_AUTH_SOCK|(DOCKER|BUILDX|(EXPERIMENTAL_)?BUILDKIT)_\w+)$/
const { DOCKER_DEFAULT_PLATFORM: _, ...DOCKER_ENV } = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => KEPT.test(name))
)
const docker = (how, ...args) => run(how, "docker", args, { env: DOCKER_ENV })
/** Compose, for this project, with the run's own values and never those of deploy/.env. */
const compose = (how, ...args) => {
  const files = ["-f", "deploy/compose.prod.yml", "-f", "deploy/compose.images.yml"]
  return docker(how, "compose", ...files, "--env-file", ENV_FILE, ...args)
}

/** What picks this project's own, in any of Docker's lists. */
const OURS = ["--filter", `label=com.docker.compose.project=${PROJECT}`]
const CONTAINERS = {
  list: ["ps", "--all", ...OURS, "--format", "{{.Names}}"],
  remove: ["rm", "--force", "--volumes"],
}
/** What a run makes, in the order Docker lets it go: how to list its names, and how to remove them. */
const MADE = [
  CONTAINERS,
  { list: ["volume", "ls", ...OURS, "--format", "{{.Name}}"], remove: ["volume", "rm"] },
  { list: ["network", "ls", ...OURS, "--format", "{{.Name}}"], remove: ["network", "rm"] },
  {
    // By their tag, so the Mac's own images stay, and one that has another name as well keeps it.
    list: [
      ...["images", "--filter", "reference=artisankatha-*:images-*"],
      ...["--format", "{{.Repository}}:{{.Tag}}"],
    ],
    remove: ["rmi"],
  },
]
const names = async (list) => (await docker("read", ...list)).split("\n").filter(Boolean)

/** The names of all that the project has: its containers, volumes, networks and images. */
async function whatIsMade() {
  const made = []
  for (const { list } of MADE) made.push(...(await names(list)))
  return made
}

/** Removes what a look at each list finds, and returns the names it found. */
async function removeWhatIsMade() {
  const found = []
  for (const { list, remove } of MADE) {
    const made = await names(list)
    found.push(...made)
    if (made.length > 0) await docker("read", ...remove, ...made).catch(() => {})
  }
  return found
}

/**
 * Removes all that the project has, and returns the names of any that stay. An interrupted command
 * may leave Docker making its last one, so it looks again until a whole look finds nothing. It looks
 * again after a list that failed too: a command joins its own process group a moment after it starts,
 * and until then a Ctrl-C stops it.
 */
async function removeAll() {
  let stay = []
  for (let look = 0; look < 10; look += 1) {
    if (look > 0) await sleep(1_000)
    stopIfInterrupted()
    stay = await removeWhatIsMade().catch((error) => [error.message])
    if (stay.length === 0) break
  }
  return stay
}

/** Stops the run when anything answers on Caddy's port, by either of localhost's addresses. */
async function needPort() {
  const answers = (host) =>
    new Promise((resolve) => {
      const socket = net.connect({ host, port: PORT, timeout: 2_000 })
      const end = (answer) => {
        socket.destroy()
        resolve(answer)
      }
      socket.on("connect", () => end(true))
      socket.on("timeout", () => end(true))
      socket.on("error", () => end(false))
    })
  if ((await answers("127.0.0.1")) || (await answers("::1"))) {
    throw new Error(
      `port ${PORT} is taken, and the store's Caddy needs it: stop what uses it, such as the Mac's own store, and run this again`
    )
  }
}

/** Listens on LOCK_PORT for as long as this process lasts, and stops the run when another does. */
function takeTurn() {
  const taken = `port ${LOCK_PORT} is taken, and each run holds it so that two never share a store: wait for the image check that is running, or, if none is running, stop the program that uses the port`
  return new Promise((resolve, reject) => {
    const turn = net.createServer((socket) => socket.destroy()).unref()
    turn.on("error", (error) => reject(error.code === "EADDRINUSE" ? new Error(taken) : error))
    turn.listen(LOCK_PORT, "127.0.0.1", resolve)
  })
}

/** Makes the run's folder and its env file: a new value for each secret, which only you can read. */
function makeSettings(sha) {
  const hex = () => randomBytes(32).toString("hex")
  const made = {
    POSTGRES_PASSWORD: hex(),
    REDIS_PASSWORD: hex(),
    JWT_SECRET: hex(),
    COOKIE_SECRET: hex(),
    REVALIDATE_SECRET: hex(),
    OTP_HASH_SECRET: hex(),
    ORDER_LINK_SECRET: hex(),
    NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    SHIPROCKET_PASSWORD: hex(),
    SHIPROCKET_WEBHOOK_TOKEN: hex(),
  }
  secrets = Object.values(made)
  const settings = { IMAGE_TAG: sha, SHIPROCKET_EMAIL: "image-check@example.com", ...made }
  const lines = Object.entries(settings).map(([name, value]) => `${name}=${value}\n`)
  mkdirSync(FOLDER, { mode: 0o700 })
  writeFileSync(ENV_FILE, lines.join(""), { mode: 0o600, flag: "wx" })
}

async function printLogs() {
  if ((await names(CONTAINERS.list)).length === 0) return
  say("The containers' logs")
  await compose("show", "logs", "--no-color")
}

/** Whether this run has begun to make things, all of which it removes at its end. */
let making = false

async function check() {
  await takeTurn()
  // No other run is going, so the folder is a killed run's, with its secrets.
  rmSync(FOLDER, { recursive: true, force: true })
  const sha = (await run("read", "git", ["rev-parse", "HEAD"])).trim()
  // Whatever the project has is a killed run's too, and its Caddy may be what holds the port.
  const publish = ["--filter", `publish=${PORT}`]
  const caddy = await names(["ps", ...OURS, ...publish, "--format", "{{.Names}}"])
  if (caddy.length === 0) await needPort()
  making = true
  const killed = await whatIsMade()
  if (killed.length > 0) {
    say(`Removing what a killed run left: ${killed.join(", ")}`)
    const stay = await removeAll()
    if (stay.length > 0) throw new Error(`Docker keeps what a killed run left: ${stay.join(", ")}`)
    await needPort()
  }
  makeSettings(sha)

  say("Building the backend's image and the storefront's")
  await compose("terminal", "build", "backend", "storefront")
  say("Building the deploy image")
  const deploy = ["--file", "deploy/Dockerfile", "--tag", `artisankatha-deploy:images-${sha}`]
  await docker("terminal", "build", ...deploy, "deploy")

  say("Starting Postgres and Redis")
  await compose("show", "up", "--detach", "--wait", "postgres", "redis")
  say("Migrating the database")
  await compose("show", "run", "--rm", "--no-TTY", "migrate")
  say("Making the demo store")
  await compose("show", "run", "--rm", "--no-TTY", "seed")
  // The storefront's publishable key, which setup-store made. It is public: every page sends it.
  const key = await compose(
    "read",
    ...["exec", "--no-TTY", "postgres", "psql", "-U", "artisankatha", "-d", "artisankatha", "-Atc"],
    "select token from api_key where type = 'publishable' and revoked_at is null order by created_at limit 1"
  )
  appendFileSync(ENV_FILE, `MEDUSA_PUBLISHABLE_KEY=${key.trim()}\n`)
  say("Starting the store")
  await needPort()
  await compose("show", "up", "--detach", "--wait")

  say("Running the cases")
  const cases = ["playwright", "test", "--config", "images/playwright.config.ts"]
  await run("show", "npx", ["--no-install", ...cases, "--output", path.join(FOLDER, "results")], {
    cwd: path.join(ROOT, "tests/e2e"),
  })
}

let failure
try {
  await check()
} catch (error) {
  failure = error
}
cleaning = true
let left = []
if (making) {
  if (failure && !interrupted) await printLogs().catch((error) => console.error(error.message))
  say("Removing the containers, volumes, networks and images")
  rmSync(FOLDER, { recursive: true, force: true })
  left = await removeAll()
}
if (left.length > 0) console.error(`\ntest:images: these are left behind: ${left.join(", ")}`)
if (failure) console.error(`\ntest:images: ${failure.message}`)
if (!failure && left.length === 0) say("The image check passed")
process.exitCode = interrupted
  ? 128 + constants.signals[interrupted]
  : failure || left.length
    ? 1
    : 0
