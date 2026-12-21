import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"

// The backups (ADR 0149). backup.sh runs here in a folder of its own with stand-ins for docker, age,
// rclone and curl, so a case sees what would reach each provider, and what the operator would read.
// That a real dump opens and restores is open.sh's to say, and the lesson of every month.

const HERE = import.meta.dirname
const read = (file) => readFileSync(path.join(HERE, file), "utf8")

const SETTINGS = {
  S3_ENDPOINT: "https://made-up.example.test",
  S3_BUCKET: "photographs-bucket",
  S3_PREFIX: "pieces",
  S3_ACCESS_KEY_ID: "photographs-id",
  S3_SECRET_ACCESS_KEY: "photographs-secret",
  BACKUP_R2_BUCKET: "r2-bucket",
  BACKUP_R2_ACCESS_KEY_ID: "r2-id",
  BACKUP_R2_SECRET_ACCESS_KEY: "r2-secret",
  BACKUP_S3_BUCKET: "mumbai-bucket",
  BACKUP_S3_ACCESS_KEY_ID: "mumbai-id",
  BACKUP_S3_SECRET_ACCESS_KEY: "mumbai-secret",
  BACKUP_HEARTBEAT_URL: "https://heartbeat.example.test/made-up",
}
const PLAIN = "a shopper's name and address"
const NAME = String.raw`\d{4}-\d{2}-\d{2}T\d{6}Z\.dump\.age`

/**
 * A store's folder with backup.sh in it. Each provider is a folder under `places`, which the
 * stand-in for rclone writes to as the real one would. `rclone`, `docker` and `curl` are lines of
 * shell that run first in each stand-in, to make it fail.
 */
function store(t, { settings = {}, rclone = "", docker = "", curl = "" } = {}) {
  const at = mkdtempSync(path.join(tmpdir(), "artisankatha-backup-"))
  t.after(() => rmSync(at, { recursive: true, force: true }))
  const [bin, places, calls] = ["bin", "places", "calls.txt"].map((name) => path.join(at, name))
  mkdirSync(bin)
  cpSync(path.join(HERE, "backup"), path.join(at, "backup"), { recursive: true })
  const set = Object.entries({ ...SETTINGS, ...settings }).map(
    ([name, value]) => `${name}=${value}`
  )
  writeFileSync(path.join(at, "settings"), set.join("\n"))

  const standIn = (name, lines) => {
    writeFileSync(path.join(bin, name), `#!/bin/bash\necho "${name} $*" >>"${calls}"\n${lines}\n`)
    chmodSync(path.join(bin, name), 0o755)
  }
  standIn(
    "docker",
    `${docker}
    case "$*" in
      *"config --environment") cat "${at}/settings" ;;
      *pg_dump*) printf '%s' "${PLAIN}" ;;
    esac`
  )
  // What age writes holds the keys it was told to use, and nothing of what it read.
  standIn("age", `[ "$(cat)" = "${PLAIN}" ] && grep -v '^#' "$2" | sed 's/^/for /'`)
  // "r2:bucket/name" is the file places/r2/bucket/name.
  standIn(
    "rclone",
    `${rclone}
    env | grep '^RCLONE_' >"${at}/rclone.env"
    if [ "$1" = copyto ]; then
      to="${places}/\${4/://}"
      mkdir -p "$(dirname "$to")"
      cp "$3" "$to"
    fi`
  )
  standIn("curl", curl)
  return {
    at,
    run: () =>
      spawnSync("bash", [path.join(at, "backup/backup.sh")], {
        env: { PATH: `${bin}:${process.env.PATH}`, HOME: at, TMPDIR: at },
        encoding: "utf8",
      }),
    calls: () => readFileSync(calls, "utf8").trim().split("\n"),
    /** What rclone was told in its environment, by name. */
    told: () =>
      Object.fromEntries(
        readFileSync(path.join(at, "rclone.env"), "utf8")
          .trim()
          .split("\n")
          .map((line) => line.split(/=(.*)/s))
      ),
    /** The names of the files a provider holds in a folder. */
    holds: (place, folder) => {
      const listed = spawnSync("ls", [path.join(places, place, folder)], { encoding: "utf8" })
      return listed.stdout.split("\n").filter(Boolean)
    },
    contents: (place, file) => readFileSync(path.join(places, place, file), "utf8"),
  }
}
const R2 = "r2/r2-bucket"
const MUMBAI = "mumbai/mumbai-bucket"
const pings = (calls) => calls.filter((call) => call.startsWith("curl "))

test("a backup puts the same encrypted dump with both providers, then tells HetrixTools", (t) => {
  const { at, run, calls, holds, contents } = store(t)
  const done = run()
  assert.equal(done.status, 0, done.stderr)
  const [name] = holds(R2, "dumps")
  assert.match(name, new RegExp(`^${NAME}$`))
  assert.deepEqual(holds(MUMBAI, "dumps"), [name])
  assert.equal(contents(MUMBAI, `dumps/${name}`), contents(R2, `dumps/${name}`))
  assert.equal(pings(calls()).length, 1)
  assert.match(calls().at(-1), /^curl /)
  assert.equal(readFileSync(path.join(at, "last-backup"), "utf8"), `${name}\n`)
})

test("what leaves the server is encrypted to both keys, and the plain dump is never a file", (t) => {
  // The stand-in for rclone looks at the work folder while it is there.
  const { at, run, holds, contents } = store(t, {
    rclone: `[ "$1" != copyto ] || grep -rl "${PLAIN}" "$(dirname "$3")" >>"$HOME/plain.txt"; touch "$HOME/plain.txt"`,
  })
  assert.equal(run().status, 0)
  const keys = read("backup/keys.txt").match(/^age1\S+$/gm)
  const [name] = holds(R2, "dumps")
  assert.deepEqual(
    contents(R2, `dumps/${name}`).trim().split("\n"),
    keys.map((key) => `for ${key}`)
  )
  assert.equal(readFileSync(path.join(at, "plain.txt"), "utf8"), "")
})

test("the month's first whole backup is kept for years as well, and the next one isn't", (t) => {
  const { at, run, calls, holds } = store(t)
  const monthly = () => calls().filter((call) => /^rclone copyto .*\/monthly\//.test(call)).length
  run()
  for (const place of [R2, MUMBAI]) assert.deepEqual(holds(place, "monthly"), holds(place, "dumps"))
  assert.equal(monthly(), 2)
  run()
  assert.equal(monthly(), 2)
  // The server's own note decides, so a file planted at a provider can't stand in for the month's.
  writeFileSync(path.join(at, "last-backup"), "2026-11-30T210000Z.dump.age\n")
  run()
  assert.equal(monthly(), 4)
})

test("the photographs go from their bucket to Mumbai, and no other file in it does", (t) => {
  const { run, calls } = store(t)
  run()
  const [copy] = calls().filter((call) => call.startsWith("rclone copy "))
  assert.match(copy, / photographs:photographs-bucket\/pieces mumbai:mumbai-bucket\/photographs$/)
  // Admin's exports are CSV files in the same bucket. Every format an upload is kept in is here.
  const [, kinds] = copy.match(/--include \*\.\{(\S+)\}/)
  const kept = readFileSync(path.join(HERE, "../apps/backend/src/lib/media-validation.ts"), "utf8")
    .match(/extensions: \[[^\]]+\]/g)
    .flatMap((row) => [...row.matchAll(/"\.(\w+)"/g)].map(([, kind]) => kind))
  assert.deepEqual(kinds.split(",").sort(), kept.sort())
})

for (const [place, other] of [
  ["r2", MUMBAI],
  ["mumbai", R2],
]) {
  test(`with ${place} away, the dump still reaches the other, and the backup says what failed`, (t) => {
    const { at, run, calls, holds } = store(t, {
      rclone: `case "$*" in *" ${place}:"*) echo "the reason" >&2; exit 1 ;; esac`,
    })
    const stopped = run()
    assert.notEqual(stopped.status, 0)
    assert.equal(holds(other, "dumps").length, 1)
    assert.match(stopped.stderr, /the reason/)
    assert.match(stopped.stderr, new RegExp(`What failed, with the reason above: ${place}:`))
    // Silence is the alarm: HetrixTools hears nothing, and check.sh sees an old backup.
    assert.deepEqual(pings(calls()), [])
    assert.ok(!existsSync(path.join(at, "last-backup")))
  })
}

test("each provider gets its own key, and is asked for nothing its key may not do", (t) => {
  const { run, calls, told } = store(t)
  run()
  const R2_PLACE = { TYPE: "s3", PROVIDER: "Cloudflare", ENDPOINT: SETTINGS.S3_ENDPOINT }
  const expected = {
    PHOTOGRAPHS: { ...R2_PLACE, ACCESS_KEY_ID: "photographs-id" },
    R2: { ...R2_PLACE, ACCESS_KEY_ID: "r2-id" },
    MUMBAI: { TYPE: "s3", PROVIDER: "AWS", REGION: "ap-south-1", ACCESS_KEY_ID: "mumbai-id" },
  }
  const env = told()
  for (const [place, options] of Object.entries(expected)) {
    const secret = options.ACCESS_KEY_ID.replace("-id", "-secret")
    for (const [name, value] of Object.entries({ ...options, SECRET_ACCESS_KEY: secret }))
      assert.equal(env[`RCLONE_CONFIG_${place}_${name}`], value, `${place}'s ${name}`)
  }
  // Mumbai's key can't read a file back, and no token may look at its bucket.
  assert.equal(env.RCLONE_S3_NO_HEAD, "true")
  assert.equal(env.RCLONE_S3_NO_CHECK_BUCKET, "true")
  for (const call of calls().filter((said) => said.startsWith("rclone copyto ")))
    assert.match(call, / --no-check-dest /)
  assert.match(
    calls().find((said) => said.startsWith("rclone copy ")),
    / --ignore-existing /
  )
})

test("a backup that HetrixTools doesn't hear of is whole all the same, so a deploy goes on", (t) => {
  const { at, run } = store(t, { curl: "exit 22" })
  const done = run()
  assert.equal(done.status, 0)
  assert.match(done.stderr, /HetrixTools didn't take the call/)
  assert.ok(existsSync(path.join(at, "last-backup")))
})

test("a dump that stops halfway is never uploaded", (t) => {
  const { run, calls } = store(t, {
    docker: `case "$*" in *pg_dump*) printf '%s' "${PLAIN}"; echo "the reason" >&2; exit 1 ;; esac`,
  })
  const stopped = run()
  assert.notEqual(stopped.status, 0)
  assert.match(stopped.stderr, /the reason/)
  assert.ok(!calls().some((call) => call.startsWith("rclone ")))
})

test("a missing setting is named before anything is dumped", (t) => {
  const { run, calls } = store(t, { settings: { BACKUP_S3_SECRET_ACCESS_KEY: "" } })
  assert.match(run().stderr, /BACKUP_S3_SECRET_ACCESS_KEY has no value/)
  assert.ok(!calls().some((call) => call.includes("pg_dump")))
})

test("no key, nor the alarm's address, is on a command line, where every user of the server could read it", (t) => {
  const { run, calls } = store(t)
  run()
  const said = calls().join("\n")
  for (const [name, value] of Object.entries(SETTINGS))
    if (/ACCESS_KEY|HEARTBEAT/.test(name)) assert.ok(!said.includes(value), name)
})

test("the Mac, which has no heartbeat, backs up without one", (t) => {
  const { run, calls } = store(t, { settings: { BACKUP_HEARTBEAT_URL: "" } })
  assert.equal(run().status, 0)
  assert.deepEqual(pings(calls()), [])
})

test("keys.txt holds two different public keys, and nothing private", () => {
  const lines = read("backup/keys.txt")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
  assert.equal(lines.length, 2)
  assert.notEqual(lines[0], lines[1])
  for (const line of lines) assert.match(line, /^age1[02-9ac-hj-np-z]{58}$/)
  assert.doesNotMatch(read("backup/keys.txt"), /SECRET/i)
})

test("Mumbai's key can add a file and list the names, and the lock lasts no longer than 30 days", () => {
  const template = read("backup/aws.yml")
  assert.deepEqual(template.match(/\b[a-z0-9]+:[A-Z]\w+/g), ["s3:PutObject", "s3:ListBucket"])
  assert.match(template, /Mode: COMPLIANCE/)
  // Nobody, AWS included, can end a lock early, so a wrong number here can't be put right.
  const [, days] = template.match(/LockDays:\n(?: {4}.*\n)*? {4}MaxValue: (\d+)/)
  assert.equal(days, "30")
})

/**
 * Runs restore.sh in a folder of its own, on the Mac's way in. `docker` is the lines its stand-in
 * runs first; `settings.sh` only says what it was given.
 */
function restore(t, word, { answer = "restore", docker = "", key = "pk_ofthedump" } = {}) {
  const at = mkdtempSync(path.join(tmpdir(), "artisankatha-restore-"))
  t.after(() => rmSync(at, { recursive: true, force: true }))
  const bin = path.join(at, "bin")
  mkdirSync(bin)
  cpSync(path.join(HERE, "backup"), path.join(at, "backup"), { recursive: true })
  writeFileSync(path.join(at, "opened.dump"), "a dump")
  writeFileSync(path.join(at, "settings.sh"), 'echo "settings $*" >>"$(dirname "$0")/calls.txt"')
  // id says the operator on the Mac, whoever runs the case, root too.
  writeFileSync(path.join(bin, "id"), "#!/bin/sh\necho 501\n")
  chmodSync(path.join(bin, "id"), 0o755)
  // What psql is given on its input is the part worth reading, so it is written down too.
  writeFileSync(
    path.join(bin, "docker"),
    `#!/bin/bash
    said="$*"
    case "$said" in *psql*) said+=" $(tr '\\n' ' ')" ;; esac
    echo "docker $said" >>"${at}/calls.txt"
    ${docker}
    case "$said" in *"select token from api_key"*) printf '${key}' ;; esac`
  )
  chmodSync(path.join(bin, "docker"), 0o755)
  const done = spawnSync("bash", [path.join(at, "backup/restore.sh"), word], {
    cwd: at,
    input: `${answer}\n`,
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: at },
    encoding: "utf8",
  })
  const calls = readFileSync(path.join(at, "calls.txt"), "utf8").trim().split("\n")
  /** The place of the first call that has these words, or -1. */
  const when = (words) => calls.findIndex((call) => call.includes(words))
  return { ...done, calls, when }
}
const SWAP = "rename to artisankatha;"

test("a restore fills a second database first, and changes nothing until the operator says restore", (t) => {
  for (const answer of ["", "yes", "Restore"]) {
    const { status, stderr, calls, when } = restore(t, "opened.dump", { answer })
    assert.notEqual(status, 0)
    assert.match(stderr, /nothing has changed/)
    assert.ok(when("pg_restore") > 0)
    assert.equal(when(" rm "), -1)
    assert.equal(when(SWAP), -1)
    assert.match(calls.at(-1), /drop database if exists artisankatha_restored/)
  }
})

test("a restore stops the store, changes the databases' places, and starts it with the dump's own key", (t) => {
  const { status, stderr, when } = restore(t, "opened.dump")
  assert.equal(status, 0, stderr)
  const order = [
    "pg_restore -U artisankatha -d artisankatha_restored ",
    "rm --stop --force storefront backend",
    "alter database artisankatha rename to artisankatha_before; alter database artisankatha_restored",
    "flushall",
    "settings MEDUSA_PUBLISHABLE_KEY pk_ofthedump",
    "-T migrate",
    "up -d --wait storefront",
    "--no-deps caddy",
  ].map(when)
  assert.ok(!order.includes(-1), `something didn't run: ${order}`)
  assert.deepEqual(
    order,
    order.toSorted((a, b) => a - b)
  )
})

test("a dump that doesn't restore leaves the store as it is", (t) => {
  const { status, stderr, when } = restore(t, "opened.dump", {
    docker: `case "$said" in *pg_restore*) echo "the reason" >&2; exit 1 ;; esac`,
  })
  assert.notEqual(status, 0)
  assert.match(stderr, /the reason[\s\S]*nothing has changed/)
  assert.equal(when(" rm "), -1)
})

test("a restore that fails after the change says why, and how to go back", (t) => {
  const { status, stderr } = restore(t, "opened.dump", {
    docker: `case "$said" in *"-T migrate"*) echo "the reason"; exit 1 ;; esac`,
  })
  assert.notEqual(status, 0)
  assert.match(stderr, /the reason[\s\S]*restore\.sh back/)
  // Going back can stop halfway too, and then there is nothing left to go back to.
  const back = restore(t, "back", {
    docker: `case "$said" in *"-T migrate"*) exit 1 ;; esac`,
  })
  assert.match(back.stderr, /its old database again[\s\S]*docker compose up -d --wait/)
})

test("a dump can't write a setting of its own through its publishable key", (t) => {
  const { status, stderr, when } = restore(t, "opened.dump", { key: "pk_x\\nJWT_SECRET=known" })
  assert.notEqual(status, 0)
  assert.match(stderr, /no publishable key[\s\S]*restore\.sh back/)
  assert.equal(when("settings "), -1)
})

test("a second restore never takes away what the first one replaced", (t) => {
  const { status, stderr, when } = restore(t, "opened.dump", {
    docker: `case "$said" in *"datname = 'artisankatha_before'"*) echo 1 ;; esac`,
  })
  assert.notEqual(status, 0)
  assert.match(stderr, /still here, as artisankatha_before/)
  for (const words of ["drop database", "pg_restore", " rm ", SWAP]) assert.equal(when(words), -1)
})

test("a restore that stops before the change says that the store has what it had", (t) => {
  const { stderr, calls } = restore(t, "opened.dump", {
    docker: `case "$said" in *" rm "*) exit 1 ;; esac`,
  })
  assert.match(stderr, /stopped, and has what it had[\s\S]*docker compose up -d --wait/)
  assert.match(calls.at(-1), /drop database if exists artisankatha_restored/)
})

test("back puts the replaced database in its place again, and loads no dump", (t) => {
  const { status, stderr, when } = restore(t, "back")
  assert.equal(status, 0, stderr)
  assert.equal(when("pg_restore"), -1)
  assert.ok(when("alter database artisankatha_before rename to artisankatha;") > 0)
})
