import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"

// The deploy (ADR 0148): deploy.sh on the Mac, settings.sh and switch.sh on the server, and
// production's public values. Each script runs here in a folder of its own, with a docker that only
// writes down what it was asked, so a case sees what the operator would: what ran, in what order,
// what was said, and what the .env holds after.

const HERE = import.meta.dirname
const read = (file) => readFileSync(path.join(HERE, file), "utf8")
const OLD = "1".repeat(40)
const NEW = "2".repeat(40)
// The digests of NEW's two images, as its release pushed them.
const BACKEND = `sha256:${"b".repeat(64)}`
const STOREFRONT = `sha256:${"5".repeat(64)}`

const compose = read("compose.prod.yml")
const production = Object.fromEntries(
  read("build/production.env")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split(/=(.*)/s))
)
/** settings.sh's table: each setting's name, how the server gets it, and the rest of its row. */
const TABLE = read("settings.sh")
  .match(/<<'TABLE'\n([\s\S]*?)\nTABLE\n/)[1]
  .split("\n")
  .map((row) => row.split("|"))

// What only the operator has, each in the form its service gives it. The password holds what a shell
// and Compose would each read as something else.
const ANSWERS = {
  ORDER_ALERT_EMAIL: "orders@example.test",
  S3_ENDPOINT: `https://${"a".repeat(32)}.r2.cloudflarestorage.com`,
  S3_ACCESS_KEY_ID: "b".repeat(32),
  S3_SECRET_ACCESS_KEY: "c".repeat(64),
  SES_ACCESS_KEY_ID: `AKIA${"D".repeat(16)}`,
  SES_SECRET_ACCESS_KEY: "e/+E".repeat(10),
  GOOGLE_CLIENT_ID: "123-abc.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "GOCSPX-made-up-for-this-test",
  TURNSTILE_SECRET_KEY: `0x${"4A".repeat(16)}`,
  SHIPROCKET_EMAIL: "api@example.test",
  SHIPROCKET_PASSWORD: 'pa$HOME "#\\ \\1&x',
  SENTRY_DSN_BACKEND: `https://${"3".repeat(32)}@o4511.ingest.de.sentry.io/1`,
  SENTRY_DSN_STOREFRONT: `https://${"4".repeat(32)}@o4511.ingest.sentry.io/2`,
  BACKUP_R2_ACCESS_KEY_ID: "1".repeat(32),
  BACKUP_R2_SECRET_ACCESS_KEY: "2".repeat(64),
  BACKUP_S3_ACCESS_KEY_ID: `AKIA${"F".repeat(16)}`,
  BACKUP_S3_SECRET_ACCESS_KEY: "g/+G".repeat(10),
  BACKUP_HEARTBEAT_URL: "https://heartbeat.example.test/made-up",
}
const ALL_ANSWERS = `${Object.values(ANSWERS).join("\n")}\n`

/** A folder that stands in for the server's, gone when the case ends. */
function folder(t) {
  const made = mkdtempSync(path.join(tmpdir(), "deploy-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  return made
}

/**
 * A command that writes down each call in calls.txt, with the commit Compose would run and, once
 * they are given, the digests of its two images, then runs the lines given.
 */
function standIn(bin, name, lines = "") {
  mkdirSync(bin, { recursive: true })
  const file = path.join(bin, name)
  const digests = "${BACKEND_DIGEST+ ${BACKEND_DIGEST:-by tag} ${STOREFRONT_DIGEST:-by tag}}"
  writeFileSync(
    file,
    `#!/bin/sh\necho "\${IMAGE_TAG:-no commit}${digests}: ${name} $*" >>"${bin}/calls.txt"\n${lines}\n`
  )
  chmodSync(file, 0o755)
}
/** How a stand-in writes down the images Compose runs: a commit's, by its digests or by its tag. */
const images = (sha, [backend, storefront] = ["by tag", "by tag"]) =>
  `${sha} ${backend} ${storefront}: `
/** The shell's own few settings, so no setting or key of yours reaches a script or a test's output. */
const shell = (extra = {}) => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => ["PATH", "HOME", "TMPDIR"].includes(name) || name.startsWith("DOCKER_")
    )
  ),
  ...extra,
})
const calls = (bin) => {
  try {
    return readFileSync(path.join(bin, "calls.txt"), "utf8").trim().split("\n")
  } catch {
    return []
  }
}

function settings(store, args = [], input = "") {
  copyFileSync(path.join(HERE, "settings.sh"), path.join(store, "settings.sh"))
  return spawnSync("bash", [path.join(store, "settings.sh"), ...args], {
    input,
    env: shell(),
    encoding: "utf8",
  })
}
const envOf = (store) =>
  Object.fromEntries(
    readFileSync(path.join(store, ".env"), "utf8")
      .trim()
      .split("\n")
      .map((line) => line.match(/^([A-Z0-9_]+)='(.*)'$/).slice(1))
  )

test("production's storefront is built with every public value its Dockerfile takes, for the addresses the server uses", () => {
  const taken = [
    ...readFileSync(path.join(HERE, "../apps/storefront/Dockerfile"), "utf8").matchAll(
      /^ARG (NEXT_PUBLIC_\w+)$/gm
    ),
  ].map(([, name]) => name)
  assert.deepEqual(Object.keys(production).sort(), taken.sort())
  assert.equal(production.NEXT_PUBLIC_SITE_URL, compose.match(/STOREFRONT_URL: .*(https:\S+)/)[1])
  const [, , media] = TABLE.find(([name]) => name === "S3_FILE_URL")
  assert.equal(production.NEXT_PUBLIC_MEDIA_URL, media)
  // Cloudflare's published test keys pass or fail every shopper.
  assert.doesNotMatch(production.NEXT_PUBLIC_TURNSTILE_SITE_KEY, /^[123]x0{10}/)
  // The tests build with a token of zeros, which counts for no site.
  assert.match(production.NEXT_PUBLIC_CF_BEACON_TOKEN, /^(?!0+$)[0-9a-f]{32}$/)
})

test("settings.sh knows every setting of .env.example but the Mac's own two", () => {
  const listed = [...read(".env.example").matchAll(/^([A-Z0-9_]+)=/gm)].map(([, name]) => name)
  const expected = listed.filter((name) => !name.startsWith("NEXT_PUBLIC_"))
  // COMPOSE_FILE is Compose's own setting: the Mac names its two files on the command line.
  assert.deepEqual(TABLE.map(([name]) => name).sort(), [...expected, "COMPOSE_FILE"].sort())
})

test("settings.sh asks for what only the operator has, makes the store's own secrets, and prints no secret", (t) => {
  const store = folder(t)
  const run = settings(store, [], ALL_ANSWERS)
  assert.equal(run.status, 0, run.stderr)
  const env = envOf(store)
  for (const [name, answer] of Object.entries(ANSWERS)) assert.equal(env[name], answer, name)
  const made = TABLE.filter(([, how]) => how === "hex").map(([name]) => name)
  for (const name of made) assert.match(env[name], /^[0-9a-f]{64}$/, name)
  assert.equal(new Set(made.map((name) => env[name])).size, made.length, "two secrets are the same")
  assert.equal(Buffer.from(env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY, "base64").length, 32)
  assert.equal(env.APP_ENV, "production")
  // Ordering opens later, with live keys: until then the store has none.
  assert.deepEqual(
    Object.keys(env).filter((name) => name.startsWith("RAZORPAY_")),
    []
  )
  assert.equal(statSync(path.join(store, ".env")).mode & 0o777, 0o600)
  const secrets = TABLE.filter(([, how]) => ["hex", "base64", "secret"].includes(how))
  for (const [name] of secrets)
    assert.ok(!`${run.stdout}${run.stderr}`.includes(env[name]), `${name} is printed`)
})

test("Compose reads each setting as it was typed, a $ and a quote in it too", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const config = execFileSync(
    "docker",
    ["compose", "-f", "compose.prod.yml", "--env-file", path.join(store, ".env")].concat([
      "config",
      "--format",
      "json",
    ]),
    { cwd: HERE, env: shell({ IMAGE_TAG: NEW }), encoding: "utf8" }
  )
  // Compose writes a $ as $$ in what it prints, so its output can be read back as a file.
  const { environment } = JSON.parse(config).services.backend
  assert.equal(environment.SHIPROCKET_PASSWORD.replaceAll("$$", "$"), ANSWERS.SHIPROCKET_PASSWORD)
})

test("settings.sh run again asks for nothing and changes nothing", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const before = readFileSync(path.join(store, ".env"), "utf8")
  const again = settings(store)
  assert.equal(again.status, 0, again.stderr)
  assert.equal(readFileSync(path.join(store, ".env"), "utf8"), before)
})

test("settings.sh asks again for a value in the wrong form, and goes on from where it stopped", (t) => {
  const store = folder(t)
  // The wrong half of the key first, then nothing more: the run stops at the next question.
  const stopped = settings(
    store,
    [],
    [ANSWERS.ORDER_ALERT_EMAIL, ANSWERS.S3_SECRET_ACCESS_KEY, `  ${ANSWERS.S3_ENDPOINT} `, ""].join(
      "\n"
    )
  )
  assert.notEqual(stopped.status, 0)
  assert.equal(envOf(store).S3_ENDPOINT, ANSWERS.S3_ENDPOINT)
  const rest = Object.values(ANSWERS).slice(2).join("\n")
  const finished = settings(store, [], `${rest}\n`)
  assert.equal(finished.status, 0, finished.stderr)
  assert.equal(envOf(store).SHIPROCKET_PASSWORD, ANSWERS.SHIPROCKET_PASSWORD)
})

test("settings.sh takes one setting by name: a new key asked for, or a value given, and no other", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const before = envOf(store)
  assert.equal(settings(store, ["S3_ACCESS_KEY_ID"], `${"f".repeat(32)}\n`).status, 0)
  assert.equal(settings(store, ["IMAGE_TAG", NEW]).status, 0)
  assert.deepEqual(envOf(store), { ...before, S3_ACCESS_KEY_ID: "f".repeat(32), IMAGE_TAG: NEW })
  const refused = {
    POSTGRES_PASSWORD: /Postgres keeps this one too/,
    S3_BUCKET: /this file's table/,
    NO_SUCH_SETTING: /no setting NO_SUCH_SETTING/,
  }
  for (const [name, why] of Object.entries(refused))
    assert.match(settings(store, [name]).stderr, why)
})

test("settings.sh makes a new secret of the store's own when it is named, and never shows it", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const before = envOf(store)
  const run = settings(store, ["JWT_SECRET"])
  const { JWT_SECRET } = envOf(store)
  assert.match(JWT_SECRET, /^[0-9a-f]{64}$/)
  assert.notEqual(JWT_SECRET, before.JWT_SECRET)
  assert.ok(!run.stdout.includes(JWT_SECRET))
})

test("settings.sh refuses a value that would make Compose read the file wrong", (t) => {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  const before = envOf(store)
  for (const value of ["it's one", "ends in \\"])
    assert.match(settings(store, ["SHIPROCKET_PASSWORD"], `${value}\n`).stderr, /make another/)
  assert.match(settings(store, ["IMAGE_TAG", "one\nJWT_SECRET=known"]).stderr, /make another/)
  assert.deepEqual(envOf(store), before)
})

/**
 * Runs switch.sh in a stand-in for the server's folder, as deploy would. `docker` is the lines its
 * stand-in runs, "$*" being what it was asked, and `backup` the lines of the backup's. `run` takes
 * a SHA, then a release's two digests, or a second word, "dump", which asks for a whole backup
 * before a commit new to the server, as root gives it. With `terminal: false` it runs as root runs
 * it when nobody is at a terminal, and the server's journal is the file `journal`.
 */
function switchTo(t, { set = {}, docker = "", backup = "", terminal = true }) {
  const store = folder(t)
  settings(store, [], ALL_ANSWERS)
  for (const [name, value] of Object.entries(set)) settings(store, [name, value])
  // The backup has its own test. Here it only says that it ran, or fails when a case asks it to.
  mkdirSync(path.join(store, "backup"))
  writeFileSync(path.join(store, "backup/backup.sh"), `docker a whole backup\n${backup}\n`)
  const script = path.join(store, "switch.sh")
  writeFileSync(script, read("switch.sh").replaceAll("/srv/artisankatha/production", store))
  const bin = path.join(store, "bin")
  // A one-shot that kept the terminal's input would take the operator's next answer.
  standIn(bin, "docker", `case "$*" in *" run "*) [ -z "$(cat)" ] || exit 9 ;; esac\n${docker}`)
  standIn(bin, "systemd-cat", `cat >>"${store}/journal"`)
  const run = (...words) =>
    spawnSync("bash", [script, ...words], {
      input: "not for a container\n",
      env: shell({ PATH: `${bin}:${process.env.PATH}`, ...(terminal ? {} : { NO_TERMINAL: "1" }) }),
      encoding: "utf8",
    })
  /** What docker was asked, in order, each call by the words that name it. */
  const ran = () =>
    calls(bin).flatMap((call) => Object.keys(PARTS).filter((part) => PARTS[part].test(call)))
  return { store, run, ran, calls: () => calls(bin) }
}
const PARTS = {
  "back up": / a whole backup$/,
  prune: / image prune /,
  pull: / pull /,
  "check a digest": / image inspect /,
  "check Caddy's rules": / run .*caddy validate/,
  migrate: / run .*-T migrate$/,
  "set the store up": / run .*setup-store\.js/,
  "start Admin": / up .*--wait backend$/,
  "start the shop": / up .*--wait storefront$/,
  "start Caddy": / up .*--no-deps caddy$/,
}
const RUNNING = { IMAGE_TAG: OLD, MEDUSA_PUBLISHABLE_KEY: "pk_made_up" }

/**
 * Docker after the pull: asked which image Compose runs for each of the store's services, then that
 * image's digests, it gives these two.
 */
const PULLED = (backend, storefront) => `case "$*" in
  *" config --images backend") echo backend-image ;;
  *" config --images storefront") echo storefront-image ;;
  *" inspect "*" backend-image") echo "ghcr.io/sugchh/artisankatha-backend@${backend}" ;;
  *" inspect "*" storefront-image") echo "ghcr.io/sugchh/artisankatha-storefront@${storefront}" ;;
esac`
/** OLD as its release left it: the .env names it and the digests of its two images. */
const OLD_RELEASE = {
  IMAGE_TAG: OLD,
  BACKEND_DIGEST: `sha256:${"a".repeat(64)}`,
  STOREFRONT_DIGEST: `sha256:${"4".repeat(64)}`,
}
/** The commit the .env names, and its digests. */
const named = (store) => {
  const { IMAGE_TAG, BACKEND_DIGEST, STOREFRONT_DIGEST } = envOf(store)
  return { IMAGE_TAG, BACKEND_DIGEST, STOREFRONT_DIGEST }
}

test("switch.sh pulls the new commit's images by their digests, checks them, migrates and starts it, and names it and its digests in the .env last", (t) => {
  const { store, run, ran, calls } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: `${PULLED(BACKEND, STOREFRONT)}
      case "$*" in *"--no-deps caddy") grep -e IMAGE_TAG -e _DIGEST "$(dirname "$0")/../.env" >&2 ;; esac`,
  })
  const done = run(NEW, BACKEND, STOREFRONT)
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(ran(), [
    "prune",
    "pull",
    "check a digest",
    "check a digest",
    "check Caddy's rules",
    "migrate",
    "start the shop",
    "start Caddy",
  ])
  // Compose takes the commit and its digests from here: without them, the old one would go on under
  // the new name.
  for (const call of calls().slice(1))
    assert.ok(call.startsWith(images(NEW, [BACKEND, STOREFRONT])), call)
  for (const value of Object.values(OLD_RELEASE))
    assert.match(
      done.stderr,
      new RegExp(value),
      "the .env named the new commit before the store ran"
    )
  assert.deepEqual(named(store), {
    IMAGE_TAG: NEW,
    BACKEND_DIGEST: BACKEND,
    STOREFRONT_DIGEST: STOREFRONT,
  })
  assert.match(done.stdout, new RegExp(`runs ${NEW}, and ran ${OLD} before`))
  // Run again, as after a stop: the commit it names as the one before is never the one it runs.
  assert.doesNotMatch(run(NEW, BACKEND, STOREFRONT).stdout, /before/)
})

test("an image with another digest than its release's is refused, and the old commit runs on, named in the .env", (t) => {
  const { store, run, ran } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: PULLED(BACKEND, `sha256:${"6".repeat(64)}`),
  })
  const stopped = run(NEW, BACKEND, STOREFRONT)
  assert.notEqual(stopped.status, 0)
  assert.match(
    stopped.stderr,
    new RegExp(`storefront's image isn't ${STOREFRONT}.*nothing has changed`)
  )
  assert.deepEqual(ran(), ["prune", "pull", "check a digest", "check a digest"])
  assert.deepEqual(named(store), OLD_RELEASE)
})

test("given the SHA alone, as when going back by hand, it runs the digests kept beside that commit's files", (t) => {
  const { store, run, ran, calls } = switchTo(t, {
    set: { ...RUNNING, ...OLD_RELEASE },
    docker: PULLED(BACKEND, STOREFRONT),
  })
  // Root keeps a release's two digests there, in the order it was given them.
  mkdirSync(path.join(store, "commits", NEW), { recursive: true })
  writeFileSync(path.join(store, "commits", NEW, "digests"), `${BACKEND} ${STOREFRONT}\n`)
  const done = run(NEW)
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(ran().slice(0, 4), ["prune", "pull", "check a digest", "check a digest"])
  for (const call of calls().slice(1))
    assert.ok(call.startsWith(images(NEW, [BACKEND, STOREFRONT])), call)
  assert.deepEqual(named(store), {
    IMAGE_TAG: NEW,
    BACKEND_DIGEST: BACKEND,
    STOREFRONT_DIGEST: STOREFRONT,
  })
})

test("a commit with no digests kept, as the Mac's deploy command left it, runs by its tag, whatever the one before ran", (t) => {
  const { store, run, ran, calls } = switchTo(t, { set: { ...RUNNING, ...OLD_RELEASE } })
  const done = run(NEW)
  assert.equal(done.status, 0, done.stderr)
  assert.ok(!ran().includes("check a digest"))
  // The .env's digests are OLD's: Compose would put them on NEW's tag, and run OLD's images.
  for (const call of calls().slice(1)) assert.ok(call.startsWith(images(NEW)), call)
  assert.deepEqual(named(store), { IMAGE_TAG: NEW, BACKEND_DIGEST: "", STOREFRONT_DIGEST: "" })
})

/** A server that has the store's database already: Docker lists its volume. */
const HAS_DATABASE =
  'case "$*" in "volume ls "*) echo artisankatha-production_postgres-data ;; esac'

test("a commit that never ran healthy here gets a whole backup before anything changes, and again when a stopped deploy is tried again", (t) => {
  const { run, ran } = switchTo(t, {
    set: RUNNING,
    docker: `${HAS_DATABASE}\ncase "$*" in *"-T migrate") exit 1 ;; esac`,
  })
  assert.notEqual(run(NEW, "dump").status, 0)
  assert.deepEqual(ran(), ["back up", "prune", "pull", "check Caddy's rules", "migrate"])
  // Its files are on the server now, and it has still never run healthy.
  assert.notEqual(run(NEW, "dump").status, 0)
  assert.equal(ran().filter((part) => part === "back up").length, 2)
})

test("root's half, which runs on the server alone, asks for the backup unless told no-backup, and says when nobody is at a terminal", () => {
  const root = read("switch.sh").match(/^if \[ "\$\(id -u\)" = 0 \]; then\n([\s\S]*?)^fi$/m)[1]
  // On every switch, whether or not the commit's files came from outside.
  assert.match(root, /^ {2}dump=dump\n {2}\[ "\$\{2:-\}" != no-backup \] \|\| dump=""$/m)
  assert.match(root, /^ {2}\[ -t 0 \] \|\| no_terminal=1$/m)
  assert.match(root, / NO_TERMINAL="\$no_terminal" /)
  assert.match(root, /bash "\$STORE\/switch\.sh" "\$sha" \$dump$/m)
})

test("a backup that fails changes nothing, and the command that deploys an urgent fix without one is said", (t) => {
  const { store, run, ran } = switchTo(t, { set: RUNNING, docker: HAS_DATABASE, backup: "exit 1" })
  const env = () => readFileSync(path.join(store, ".env"))
  const before = env()
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  assert.match(
    stopped.stderr,
    new RegExp(`without one: sudo bash \\S+/switch\\.sh ${NEW} no-backup\\n`)
  )
  assert.deepEqual(ran(), ["back up"])
  assert.deepEqual(env(), before)
  // Given no-backup, root leaves the word dump out, and the commit is deployed with no backup.
  assert.equal(run(NEW).status, 0)
  assert.equal(ran().filter((part) => part === "back up").length, 1)
})

test("going back to a commit that ran takes no backup, so a broken store can always go back", (t) => {
  // The backup fails while the file broken is there.
  const { store, run, ran } = switchTo(t, {
    set: RUNNING,
    docker: HAS_DATABASE,
    backup: "[ ! -e broken ] || exit 1",
  })
  const broken = path.join(store, "broken")
  const backups = () => ran().filter((part) => part === "back up").length
  // OLD came from the Mac's deploy command, which kept no record: the .env naming it is enough.
  writeFileSync(broken, "")
  assert.equal(run(OLD, "dump").status, 0)
  assert.equal(backups(), 0)
  rmSync(broken)
  assert.equal(run(NEW, "dump").status, 0)
  assert.equal(backups(), 1)
  // Back to OLD, and forward to NEW again: each has run here.
  writeFileSync(broken, "")
  assert.equal(run(OLD, "dump").status, 0)
  assert.equal(run(NEW, "dump").status, 0)
  assert.equal(backups(), 1)
})

test("the first deploy has no database to back up", (t) => {
  const { run, ran } = switchTo(t, { set: RUNNING, backup: "exit 1" })
  assert.equal(run(NEW, "dump").status, 0)
  assert.ok(!ran().includes("back up"))
})

for (const [what, part, failing] of [
  ["a Caddyfile that Caddy refuses", "check Caddy's rules", "caddy validate"],
  ["a migration that fails", "migrate", "-T migrate"],
]) {
  test(`${what} leaves the old commit running, and named in the .env`, (t) => {
    const { store, run, ran } = switchTo(t, {
      set: RUNNING,
      docker: `case "$*" in *"${failing}"*) echo "the reason"; exit 1 ;; esac`,
    })
    const stopped = run(NEW)
    assert.notEqual(stopped.status, 0)
    assert.match(stopped.stderr, /the reason/)
    assert.equal(ran().at(-1), part)
    assert.equal(envOf(store).IMAGE_TAG, OLD)
  })
}

/** Takes these settings out of the .env, as a later commit's new ones would be missing. */
const without = (store, names) => {
  const env = path.join(store, ".env")
  const kept = readFileSync(env, "utf8")
    .split("\n")
    .filter((line) => !names.some((name) => line.startsWith(`${name}=`)))
  writeFileSync(env, kept.join("\n"))
}

test("with no terminal, every setting only the operator has that the server lacks is named with the command that sets it, and nothing changes", (t) => {
  const { store, run, calls } = switchTo(t, { set: RUNNING, docker: HAS_DATABASE, terminal: false })
  const lacking = ["S3_ENDPOINT", "GOOGLE_CLIENT_ID"]
  without(store, lacking)
  const before = readFileSync(path.join(store, ".env"))
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  for (const name of lacking)
    assert.match(stopped.stderr, new RegExp(`sudo -u deploy bash \\S+/settings\\.sh ${name}\\n`))
  // No backup, no pull, no question: Docker is never asked anything.
  assert.deepEqual(calls(), [])
  assert.deepEqual(readFileSync(path.join(store, ".env")), before)
})

test("with no terminal, a failed step's log stays in the server's journal, and the output says how to read it", (t) => {
  const { store, run, ran } = switchTo(t, {
    set: RUNNING,
    docker: `case "$*" in *"-T migrate") echo "postgres://artisankatha:the-password@postgres refused"; exit 1 ;; esac`,
    terminal: false,
  })
  const stopped = run(NEW, "dump")
  assert.notEqual(stopped.status, 0)
  assert.equal(ran().at(-1), "migrate")
  assert.doesNotMatch(`${stopped.stdout}${stopped.stderr}`, /the-password/)
  assert.match(readFileSync(path.join(store, "journal"), "utf8"), /the-password@postgres refused/)
  assert.match(stopped.stderr, /sudo journalctl -t artisankatha-switch\b/)
  assert.equal(envOf(store).IMAGE_TAG, OLD)
})

for (const [what, failing, container, before, kept] of [
  [
    "the storefront",
    "--wait storefront",
    "artisankatha-production-storefront-1",
    OLD_RELEASE,
    [OLD_RELEASE.BACKEND_DIGEST, OLD_RELEASE.STOREFRONT_DIGEST],
  ],
  ["the edge", "--no-deps caddy", "artisankatha-production-caddy-1", {}, undefined],
]) {
  const old = kept ? "a release, by its kept digests" : "from the Mac, by its tag"
  test(`when ${what} isn't healthy, the commit before (${old}) starts again with its own files, and the switch fails, naming both commits and the container`, (t) => {
    const { store, run, ran, calls } = switchTo(t, {
      set: { ...RUNNING, ...before },
      docker: `${PULLED(BACKEND, STOREFRONT)}
        case "$*" in
          *"${failing}") [ "$IMAGE_TAG" != ${NEW} ] || exit 1 ;;
          *" ps "*) echo "artisankatha-production-backend-1 healthy"; echo "${container} unhealthy" ;;
        esac`,
    })
    // OLD's own files, and its digests if its release gave them, where root keeps them.
    const files = path.join(store, "commits", OLD)
    mkdirSync(files, { recursive: true })
    for (const file of ["compose.prod.yml", "Caddyfile"])
      writeFileSync(path.join(files, file), `OLD's ${file}\n`)
    if (kept) writeFileSync(path.join(files, "digests"), `${kept.join(" ")}\n`)
    const stopped = run(NEW, BACKEND, STOREFRONT)
    assert.notEqual(stopped.status, 0)
    assert.match(stopped.stderr, new RegExp(`${container} isn't healthy on ${NEW}.* runs ${OLD}`))
    assert.deepEqual(ran().slice(-2), ["start the shop", "start Caddy"])
    for (const call of calls().slice(-2)) assert.ok(call.startsWith(images(OLD, kept)), call)
    for (const file of ["compose.prod.yml", "Caddyfile"])
      assert.equal(readFileSync(path.join(store, file), "utf8"), `OLD's ${file}\n`)
    // The .env still names OLD, with its digests if it has any.
    const env = envOf(store)
    for (const [name, value] of Object.entries({ ...RUNNING, ...before }))
      assert.equal(env[name], value, name)
  })
}

test("on a first deploy a container that isn't healthy has nothing to go back to, and is said", (t) => {
  const { run, ran } = switchTo(t, {
    set: { MEDUSA_PUBLISHABLE_KEY: "pk_made_up" },
    docker: `case "$*" in *"--wait storefront") exit 1 ;; esac`,
  })
  const stopped = run(NEW)
  assert.notEqual(stopped.status, 0)
  assert.match(stopped.stderr, /a container isn't healthy: docker compose ps names it/)
  assert.equal(ran().filter((part) => part === "start the shop").length, 1)
})

test("the first deploy opens Admin alone until the warehouse is there, then the shop", (t) => {
  const { store, run, ran } = switchTo(t, {
    docker: `case "$*" in *setup-store*)
      if [ -e "$(dirname "$0")/warehouse" ]; then echo '{"message":"a key pk_old, then MEDUSA_PUBLISHABLE_KEY=pk_0123abc"}'
      else echo '{"message":"Production has no warehouse, and setup-store never invents one."}'; exit 1; fi ;; esac`,
  })
  const first = run(NEW)
  assert.notEqual(first.status, 0)
  assert.match(first.stdout, /Production has no warehouse/)
  assert.deepEqual(ran().slice(-3), ["set the store up", "start Admin", "start Caddy"])
  assert.ok(!ran().includes("start the shop"))
  // The operator's next command is Compose's, which runs nothing while the .env names no commit.
  assert.equal(envOf(store).IMAGE_TAG, NEW)

  writeFileSync(path.join(store, "bin/warehouse"), "")
  const second = run(NEW)
  assert.equal(second.status, 0, second.stderr)
  assert.equal(envOf(store).MEDUSA_PUBLISHABLE_KEY, "pk_0123abc")
  assert.deepEqual(ran().slice(-3), ["set the store up", "start the shop", "start Caddy"])
})

test("switch.sh refuses anything but a whole SHA and two digests, or the SHA alone, before it does anything", (t) => {
  const { run, ran } = switchTo(t, { set: RUNNING })
  for (const words of [
    [""],
    ["main"],
    [NEW.slice(0, 7)],
    [`${NEW}; reboot`],
    [NEW, BACKEND],
    [NEW, BACKEND, "latest"],
    [NEW, BACKEND, STOREFRONT.slice(0, -1)],
    [NEW, BACKEND, `${STOREFRONT}; reboot`],
    [NEW, BACKEND, STOREFRONT, "dump"],
  ])
    assert.match(run(...words).stderr, /whole SHA, .*digests/, words.join(" "))
  assert.deepEqual(ran(), [])
})

test("deploy.sh builds only GitHub's newest main, from a folder that holds nothing else, then switches the server to it", (t) => {
  const made = folder(t)
  const [github, mac] = [path.join(made, "github"), path.join(made, "mac")]
  const bin = path.join(made, "bin")
  // The registry has neither image yet, and refuses a stranger.
  standIn(bin, "docker", 'case "$*" in *"imagetools inspect"*) exit 1 ;; esac')
  standIn(bin, "curl", "printf 401")
  for (const name of ["ssh", "scp", "node"]) standIn(bin, name)
  // No GIT_DIR from a git hook, which would send these commits into the repo that runs the test, and
  // none of your own git settings.
  const env = shell({ PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: "/dev/null" })
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], {
      cwd: args[0] === "clone" || args[0] === "init" ? made : mac,
      env,
      stdio: "pipe",
      encoding: "utf8",
    })
  git("init", "--quiet", "--bare", "--initial-branch=main", github)
  git("clone", "--quiet", github, mac)
  mkdirSync(path.join(mac, "deploy/build"), { recursive: true })
  for (const file of ["deploy.sh", "build/production.env"])
    copyFileSync(path.join(HERE, file), path.join(mac, "deploy", file))
  git("add", ".")
  git("commit", "--quiet", "-m", "one")
  const deploy = () => spawnSync("bash", ["deploy/deploy.sh"], { cwd: mac, env, encoding: "utf8" })
  git("push", "--quiet", "origin", "HEAD:main")
  git("commit", "--quiet", "--allow-empty", "-m", "two")
  assert.match(deploy().stderr, /isn't GitHub's newest main/)
  git("push", "--quiet", "origin", "HEAD:main")
  writeFileSync(path.join(mac, "stray.ts"), "")
  assert.match(deploy().stderr, /git status isn't empty/)
  assert.deepEqual(calls(bin), [])

  rmSync(path.join(mac, "stray.ts"))
  const done = deploy()
  assert.equal(done.status, 0, done.stderr)
  const ran = calls(bin)
  const sha = git("rev-parse", "HEAD").trim()
  const [backend, storefront] = ran.filter((call) => call.includes(" buildx build "))
  assert.match(backend, /--platform linux\/amd64,linux\/arm64 .*artisankatha-backend:/)
  assert.match(storefront, /--platform linux\/amd64 .*artisankatha-storefront:/)
  for (const call of [backend, storefront]) assert.ok(call.includes(`:${sha} --push`), call)
  for (const [name, value] of Object.entries(production))
    assert.ok(storefront.includes(`--build-arg=${name}=${value}`), name)
  const [sent] = ran.filter((call) => call.includes(" scp "))
  for (const file of ["compose.prod.yml", "Caddyfile", "settings.sh", "switch.sh", "backup"])
    assert.ok(sent.includes(`deploy/${file} `), `${file} isn't sent`)
  assert.match(ran.at(-2), new RegExp(`ssh -t artisankatha sudo bash store/switch\\.sh ${sha}$`))
  assert.match(ran.at(-1), /node deploy\/live\.mjs$/)
})

test("deploy.sh stops before the server when a stranger could pull an image", (t) => {
  const made = folder(t)
  const mac = path.join(made, "mac")
  const bin = path.join(made, "bin")
  standIn(bin, "docker")
  standIn(bin, "curl", "printf 200")
  standIn(bin, "ssh")
  // git says what deploy.sh wants to hear: a clean folder on GitHub's newest main.
  standIn(bin, "git", `case "$*" in rev-parse*) echo ${NEW} ;; esac`)
  mkdirSync(path.join(mac, "deploy"), { recursive: true })
  copyFileSync(path.join(HERE, "deploy.sh"), path.join(mac, "deploy/deploy.sh"))
  const stopped = spawnSync("bash", ["deploy/deploy.sh"], {
    cwd: mac,
    env: shell({ PATH: `${bin}:${process.env.PATH}` }),
    encoding: "utf8",
  })
  assert.match(stopped.stderr, /make the package private/)
  assert.ok(!calls(bin).some((call) => call.includes(" ssh ")))
})
