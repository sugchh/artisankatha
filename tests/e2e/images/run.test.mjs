import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { randomInt } from "node:crypto"
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import net from "node:net"
import { constants, tmpdir } from "node:os"
import path from "node:path"
import { after, describe, test } from "node:test"

// The image check's command (ADR 0162), run whole, with a docker and an npx that stand in for the
// real ones. So a case sees what a person would: what was said, how it ended, and what is left. No
// image is built and no daemon is asked, and each case has ports and folders of its own, so it
// passes beside the Mac's own store and beside a real image check.

const REPO = path.join(import.meta.dirname, "../../..")
/** Where nothing listens: a real docker that a case reached by mistake would find no daemon. */
const DOCKER_HOST = "unix:///nowhere/docker.sock"
/** The shell's few settings that git and Docker need, so none of yours reaches a run. */
const SHELL = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => /^(PATH|HOME|TMPDIR|DOCKER_CONFIG)$/.test(name))
)

// Each case has a folder of its own in here, all in one git repository, as the command asks git for
// the commit it is on.
const HOME = realpathSync(mkdtempSync(path.join(tmpdir(), "image-check-")))
after(() => rmSync(HOME, { recursive: true, force: true, maxRetries: 5 }))
const git = (...args) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd: HOME,
    encoding: "utf8",
  })
git("init", "-q")
git("commit", "-q", "--allow-empty", "-m", "a commit")
const SHA = git("rev-parse", "HEAD").trim()

/** The project as the real Compose reads it, which needs no daemon: the names of what it makes. */
const PROJECT = JSON.parse(
  execFileSync(
    "docker",
    [
      ...["compose", "-f", "compose.prod.yml", "-f", "compose.images.yml"],
      ...["--env-file", "/dev/null", "config", "--format", "json"],
    ],
    {
      cwd: path.join(REPO, "deploy"),
      env: { ...SHELL, DOCKER_HOST, IMAGE_TAG: SHA },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }
  )
)
/** What `up` makes for each service, by its folder and name in the stand-in's. */
const MADE_BY_UP = Object.entries(PROJECT.services).map(([name, service]) => [
  name,
  [
    ...Object.keys(service.networks).map((network) => `networks/${PROJECT.networks[network].name}`),
    ...(service.volumes ?? [])
      .filter(({ type }) => type === "volume")
      .map(({ source }) => `volumes/${PROJECT.volumes[source].name}`),
    `containers/${PROJECT.name}-${name}-1`,
  ],
])
/** What the Mac's own store has on the same Docker, which a run must leave alone. */
const THE_MACS = [
  "containers/artisankatha-mac-caddy-1",
  "volumes/artisankatha-mac_postgres-data",
  "networks/artisankatha-mac_default",
  `images/artisankatha-backend:mac-${SHA}`,
]

/**
 * Docker's stand-in. What it made is an empty file by the name Docker gives it, in one of four
 * folders. It answers as Docker's and Compose's command-line reference says: a list keeps the names
 * that every filter takes, one name a line, a volume or a network in use stays, and Compose starts
 * each line of a log with its container. The backend logs every setting it was given, which the real
 * one never does. `steps` holds the lines a case adds to a step, and `port` is the one Caddy has.
 * It writes down what the cases read: each call, its environment, and the env file with its rights.
 */
const DOCKER = (state, port, steps) => `#!/bin/sh
cd "${state}" || exit 125
asked="$*"
echo "docker $asked" >>calls
env >>env
if [ "$1" = compose ]; then
  file=\${asked#*--env-file }
  cp -p "\${file%% *}" settings || exit 1
  . ./settings
fi

list() {
  ${steps.list ?? ":"}
  folder=$1 project='*' reference='*' publisher='*'
  for word; do
    case $word in
      label=com.docker.compose.project=*) project="\${word##*=}[-_]*" ;;
      reference=*) reference=\${word#*=} ;;
      publish=${port}) publisher='*-caddy-1' ;;
    esac
  done
  for name in $(ls $folder); do
    case $name in $project) case $name in $reference) case $name in $publisher) echo $name ;; esac ;; esac ;; esac
  done
}
start() {
  for service; do
    case $service in
${MADE_BY_UP.map(([name, made]) => `      ${name}) touch ${made.join(" ")} ;;`).join("\n")}
    esac
  done
}
one_shot() {
  touch containers/${PROJECT.name}-$1-run-0123456789ab
  case $1 in
    migrate) ${steps.migrate ?? ":"} ;;
    seed) ${steps.seed ?? ":"} ;;
  esac
  rm containers/${PROJECT.name}-$1-run-0123456789ab
}
remove() {
  ${steps.remove ?? ":"}
  folder=$1
  if [ $folder != containers ] && [ $folder != images ] && [ -n "$(ls containers | grep ^${PROJECT.name}-)" ]; then
    echo "Error response from daemon: $folder in use" >&2
    exit 1
  fi
  for name; do
    [ ! -e "$folder/$name" ] || { rm "$folder/$name" && echo "$name"; }
  done
}

case "$asked" in
  "ps "*"--format {{.Names}}"*) list containers "$@" ;;
  "volume ls "*"--format {{.Name}}"*) list volumes "$@" ;;
  "network ls "*"--format {{.Name}}"*) list networks "$@" ;;
  "images "*"--format {{.Repository}}:{{.Tag}}"*) list images "$@" ;;
  "rm --force "*) remove containers "$@" ;;
  "volume rm "*) remove volumes "$@" ;;
  "network rm "*) remove networks "$@" ;;
  "rmi "*) remove images "$@" ;;
  "build "*" --tag "*) tag=\${asked#* --tag } && touch "images/\${tag%% *}" ;;
  "compose "*" build backend storefront")
    touch images/${PROJECT.services.backend.image}
    ${steps.build ?? ":"}
    touch images/${PROJECT.services.storefront.image} ;;
  "compose "*" up "*" postgres redis") start postgres redis ;;
  "compose "*" up "*) start ${Object.keys(PROJECT.services).join(" ")}; ${steps.start ?? ":"} ;;
  "compose "*" run --rm "*" migrate") one_shot migrate ;;
  "compose "*" run --rm "*" seed") one_shot seed ;;
  "compose "*" exec "*" postgres psql "*) echo pk_made_up ;;
  "compose "*" logs "*)
    for name in $(list containers label=com.docker.compose.project=${PROJECT.name}); do
      echo "\${name#${PROJECT.name}-}  | \${name} is up"
    done
    sed 's/^/backend-1  | /' settings ;;
  *) echo "docker: unknown command: docker $asked" >&2; exit 1 ;;
esac
`
/** npx's stand-in, for Playwright and the cases, which are in the folder above the config's. */
const NPX = (state, steps) => `#!/bin/sh
[ -d images ] || exit 1
cd "${state}" || exit 125
echo "npx $*" >>calls
${steps.cases ?? ":"}
echo "  48 passed"
`

/** Waits until `holds()` does, or fails the case with what `what()` says then. */
async function until(holds, what, ms = 15_000) {
  for (const start = Date.now(); !holds(); await new Promise((go) => setTimeout(go, 20)))
    if (Date.now() - start > ms) assert.fail(`${what()}, after ${ms} ms`)
}

// Below the ports a system hands out by itself, on Linux and on a Mac.
let lastPort = 20_000 + randomInt(10_000)
/** Listens on the port, on 127.0.0.1, until the case ends or it is closed. */
const listen = (port) =>
  new Promise((resolve, reject) => {
    const server = net.createServer((socket) => socket.destroy())
    server.on("error", reject).listen(port, "127.0.0.1", () => resolve(server))
  })
async function freePort() {
  for (;;) {
    const port = (lastPort += 1)
    const server = await listen(port).catch(() => undefined)
    if (server) return new Promise((resolve) => server.close(() => resolve(port)))
  }
}

let cases = 0
/**
 * The command in a folder of its own: run.mjs as it is, but for its two ports and its folder, which
 * would be the real run's, and the limit a case asks for. `start` runs it, as a terminal would, and
 * gives what it said, how it ended and a way to send it a signal.
 */
async function imageCheck(t, { steps = {}, env = {}, minutes = 5 } = {}) {
  const home = path.join(HOME, String((cases += 1)))
  const [state, bin, folder] = ["docker", "bin", "secrets"].map((name) => path.join(home, name))
  for (const made of ["containers", "volumes", "networks", "images"])
    mkdirSync(path.join(state, made), { recursive: true })
  for (const name of THE_MACS) writeFileSync(path.join(state, name), "")

  const port = await freePort()
  const lock = await freePort()
  let script = readFileSync(path.join(import.meta.dirname, "run.mjs"), "utf8")
  for (const [real, own] of [
    ["const PORT = 8080\n", `const PORT = ${port}\n`],
    ["const LOCK_PORT = 18080\n", `const LOCK_PORT = ${lock}\n`],
    [`const FOLDER = "/tmp/artisankatha-images"\n`, `const FOLDER = "${folder}"\n`],
    ["const STEP_MINUTES = 5\n", `const STEP_MINUTES = ${minutes}\n`],
  ]) {
    assert.equal(script.split(real).length, 2, `run.mjs no longer says ${real}`)
    script = script.replace(real, own)
  }
  const images = path.join(home, "tests/e2e/images")
  mkdirSync(images, { recursive: true })
  writeFileSync(path.join(images, "run.mjs"), script)
  mkdirSync(bin)
  writeFileSync(path.join(bin, "docker"), DOCKER(state, port, steps), { mode: 0o755 })
  writeFileSync(path.join(bin, "npx"), NPX(state, steps), { mode: 0o755 })

  let runs = 0
  const start = () => {
    // Both of its outputs go to one file, so what it said keeps its order.
    const file = path.join(home, `said-${(runs += 1)}`)
    const output = openSync(file, "a")
    // It leads a process group, as a command that a terminal starts does.
    const child = spawn("node", [path.join(images, "run.mjs")], {
      cwd: home,
      env: { ...SHELL, DOCKER_HOST, ...env, PATH: `${bin}:${process.env.PATH}` },
      detached: true,
      stdio: ["ignore", output, output],
    })
    closeSync(output)
    let going = true
    const ended = new Promise((resolve) => {
      child.on("close", (code, signal) => {
        going = false
        // As a shell gives it: a signal that ends the command counts from 128.
        resolve(code ?? 128 + constants.signals[signal])
      })
    })
    const send = (signal) => {
      try {
        if (going) process.kill(-child.pid, signal)
      } catch {
        // It ended a moment ago.
      }
    }
    t.after(() => send("SIGKILL"))
    return { said: () => readFileSync(file, "utf8"), ended, send }
  }
  /** What a run left: of Docker's, but for the Mac's own, and its folder with the secrets. */
  const left = () => [
    ...["containers", "volumes", "networks", "images"]
      .flatMap((made) => readdirSync(path.join(state, made)).map((name) => `${made}/${name}`))
      .filter((name) => !THE_MACS.includes(name)),
    ...(existsSync(folder) ? [folder] : []),
  ]
  const read = (name) => readFileSync(path.join(state, name), "utf8")
  return { start, left, read, state, port, lock }
}

/** A step's lines that fail as a command does, after it wrote every secret on both of its outputs. */
const FAILS = "cat settings; cat settings >&2; exit 3"
/** A step's lines that wait, until the case writes the file `go` or its folder goes. */
const WAITS = ": >reached; while [ -e calls ] && [ ! -e go ]; do sleep 0.05; done"
/** The run's secrets, by name: all its env file holds but three values that are public. */
const secretsIn = (settings) =>
  settings
    .trim()
    .split("\n")
    .map((line) => line.split(/=(.*)/s))
    .filter(([name]) => !/^(IMAGE_TAG|SHIPROCKET_EMAIL|MEDUSA_PUBLISHABLE_KEY)$/.test(name))

describe("npm run test:images", { concurrency: true, timeout: 30_000 }, () => {
  test("a run builds the three images, tries the whole store, and leaves only what others have", async (t) => {
    const check = await imageCheck(t, { steps: { cases: "ls containers images >during" } })
    const run = check.start()
    assert.equal(await run.ended, 0, run.said())
    assert.match(run.said(), /48 passed[\s\S]*== The image check passed\n$/)
    const during = check.read("during").split("\n")
    for (const image of ["backend", "storefront", "deploy"])
      assert.ok(during.includes(`artisankatha-${image}:images-${SHA}`), image)
    for (const service of ["postgres", "redis", "backend", "storefront", "caddy"])
      assert.ok(during.includes(`artisankatha-images-${service}-1`), service)
    assert.deepEqual(check.left(), [])
    for (const name of THE_MACS) assert.ok(existsSync(path.join(check.state, name)), name)
  })

  test("the secrets are in a file that only the user can read, and that is gone at the end", async (t) => {
    const check = await imageCheck(t)
    const run = check.start()
    assert.equal(await run.ended, 0, run.said())
    // The stand-in's copy of the last one that Compose was given, with its rights.
    assert.equal(statSync(path.join(check.state, "settings")).mode & 0o777, 0o600)
    const values = secretsIn(check.read("settings")).map(([, value]) => value)
    assert.ok(values.length > 0)
    assert.equal(new Set(values).size, values.length, "two secrets are the same")
    assert.deepEqual(check.left(), [])
  })

  test("no setting you exported reaches Docker, but Docker's own", async (t) => {
    const env = {
      JWT_SECRET: "exported-secret",
      SHIPROCKET_EMAIL: "exported@example.com",
      COMPOSE_PROFILES: "exported-profile",
      DOCKER_DEFAULT_PLATFORM: "exported/platform",
    }
    const check = await imageCheck(t, { env })
    const run = check.start()
    assert.equal(await run.ended, 0, run.said())
    assert.doesNotMatch(check.read("env"), /exported/)
    assert.ok(check.read("env").includes(`DOCKER_HOST=${DOCKER_HOST}\n`))
  })

  test("a taken port 8080 stops it before a build, and it names the port", async (t) => {
    const check = await imageCheck(t)
    const other = await listen(check.port)
    t.after(() => other.close())
    const run = check.start()
    assert.equal(await run.ended, 1, run.said())
    assert.match(run.said(), new RegExp(`test:images: port ${check.port} is taken`))
    assert.doesNotMatch(check.read("calls"), / build | up /)
    assert.deepEqual(check.left(), [])
  })

  test("a second run beside it stops, and the first goes on to its end", async (t) => {
    const check = await imageCheck(t, { steps: { seed: WAITS } })
    const first = check.start()
    await until(() => existsSync(path.join(check.state, "reached")), first.said)
    const before = check.left()
    const second = check.start()
    assert.equal(await second.ended, 1, second.said())
    assert.match(second.said(), new RegExp(`test:images: port ${check.lock} is taken`))
    assert.deepEqual(check.left(), before)
    writeFileSync(path.join(check.state, "go"), "")
    assert.equal(await first.ended, 0, first.said())
    assert.deepEqual(check.left(), [])
  })

  test("another program on the port that a run holds stops it too, and it says what to stop", async (t) => {
    const check = await imageCheck(t)
    const other = await listen(check.lock)
    t.after(() => other.close())
    const run = check.start()
    assert.equal(await run.ended, 1, run.said())
    assert.match(run.said(), new RegExp(`test:images: port ${check.lock} is taken`))
    assert.match(run.said(), /if none is running, stop the program that uses the port/)
    assert.deepEqual(check.left(), [])
  })

  for (const step of ["migrate", "seed", "start", "cases"]) {
    test(`a failure in "${step}" ends red: the logs without a secret, then the rest is removed`, async (t) => {
      const check = await imageCheck(t, { steps: { [step]: FAILS } })
      const run = check.start()
      assert.equal(await run.ended, 1, run.said())
      assert.match(
        run.said(),
        /\npostgres-1 {2}\| [\s\S]*\n== Removing [\s\S]*\ntest:images: `.+` ended with 3\n$/
      )
      const secrets = secretsIn(check.read("settings"))
      assert.ok(secrets.length > 0)
      for (const [name, value] of secrets) {
        assert.ok(!run.said().includes(value), `${name} is printed`)
        assert.ok(
          run.said().includes(`backend-1  | ${name}=[secret]\n`),
          `${name} isn't in the log`
        )
      }
      assert.deepEqual(check.left(), [])
    })
  }

  for (const [step, words] of Object.entries({
    migrate: "docker compose .+ migrate",
    seed: "docker compose .+ seed",
    start: "docker compose .+ up .+",
    cases: "npx .+ playwright test .+",
  })) {
    test(`"${step}" that hangs is stopped at its limit, and ends as any other failure`, async (t) => {
      const check = await imageCheck(t, { steps: { [step]: WAITS }, minutes: 2 / 60 })
      const run = check.start()
      assert.equal(await run.ended, 1, run.said())
      assert.match(run.said(), /\npostgres-1 {2}\| [\s\S]*\n== Removing /)
      assert.match(
        run.said(),
        new RegExp(`\ntest:images: \`${words}\` didn't end within \\S+ minutes\n$`)
      )
      assert.deepEqual(check.left(), [])
    })
  }

  test("a build may take longer than that", async (t) => {
    const check = await imageCheck(t, { steps: { build: "sleep 2.5" }, minutes: 2 / 60 })
    const run = check.start()
    assert.equal(await run.ended, 0, run.said())
  })

  test("a build that fails ends red, and the image before it is removed", async (t) => {
    const check = await imageCheck(t, { steps: { build: "exit 1" } })
    const run = check.start()
    assert.equal(await run.ended, 1, run.said())
    assert.match(
      run.said(),
      /\ntest:images: `docker compose .* build backend storefront` ended with 1\n$/
    )
    assert.deepEqual(check.left(), [])
  })

  test("a Ctrl-C removes it all, however often it is pressed again", async (t) => {
    const check = await imageCheck(t, { steps: { seed: WAITS, remove: "sleep 0.3" } })
    const run = check.start()
    await until(() => existsSync(path.join(check.state, "reached")), run.said)
    run.send("SIGINT")
    const again = setInterval(() => run.send("SIGINT"), 100)
    t.after(() => clearInterval(again))
    assert.equal(await run.ended, 130, run.said())
    assert.match(run.said(), /\ntest:images: interrupted by SIGINT\n$/)
    assert.deepEqual(check.left(), [])
  })

  // A command joins its own process group a moment after it starts. Until then a Ctrl-C reaches it too.
  test("a Ctrl-C that stops one of the cleaning's own commands doesn't stop the cleaning", async (t) => {
    const once = "[ ! -e reached ] || [ -e stopped ] || { : >stopped; kill -INT $$; }"
    const check = await imageCheck(t, { steps: { seed: WAITS, list: once } })
    const run = check.start()
    await until(() => existsSync(path.join(check.state, "reached")), run.said)
    run.send("SIGINT")
    assert.equal(await run.ended, 130, run.said())
    assert.ok(existsSync(path.join(check.state, "stopped")))
    assert.deepEqual(check.left(), [])
  })

  test("a run after a killed one removes what that one left, and passes", async (t) => {
    const check = await imageCheck(t, { steps: { seed: WAITS } })
    const killed = check.start()
    await until(() => existsSync(path.join(check.state, "reached")), killed.said)
    killed.send("SIGKILL")
    await killed.ended
    const secrets = secretsIn(check.read("settings"))
    assert.notDeepEqual(check.left(), [])
    writeFileSync(path.join(check.state, "go"), "")
    const next = check.start()
    assert.equal(await next.ended, 0, next.said())
    assert.match(
      next.said(),
      /== Removing what a killed run left: .*artisankatha-images-postgres-1/
    )
    assert.notDeepEqual(secretsIn(check.read("settings")), secrets)
    assert.deepEqual(check.left(), [])
  })
})
