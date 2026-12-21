import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  chmodSync,
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"

// The check's lint of the shell scripts and the workflows (ADR 0155), in its quick job. The workflow
// is read as text, as scripts/ci-jobs.test.mjs reads it: each job starts on a line with two spaces
// and its id, each step on a line with six spaces and a dash, and a step's script sits ten spaces in.

const ROOT = path.join(import.meta.dirname, "..")
const workflow = readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8")
const quick = workflow
  .split(/^jobs:\n/m)[1]
  .split(/^(?= {2}[a-z][\w-]*:$)/m)
  .find((job) => job.startsWith("  quick:"))
const steps = (quick ?? "").split(/^(?= {6}- )/m).slice(1)
/** The quick job's step of that name: its script, as the runner runs it, and its env. */
function step(name) {
  const text = steps.find((item) => item.startsWith(`      - name: ${name}\n`))
  assert.ok(text, `the quick job has no step named ${name}`)
  const run = text.match(/^ {8}run: \|\n((?: {10}.*\n|\n)+)/m)?.[1].replace(/^ {10}/gm, "")
  const env = text.match(/^ {8}env:\n((?: {10}.*\n)+)/m)?.[1] ?? ""
  return {
    run,
    env: Object.fromEntries(
      [...env.matchAll(/^ {10}(\w+): (.+)$/gm)].map(([, key, value]) => [key, value])
    ),
  }
}

// The folders .gitignore names: a name alone at any depth, a name with a slash in it from the root.
const IGNORED = readFileSync(path.join(ROOT, ".gitignore"), "utf8")
  .split("\n")
  .filter((line) => line.endsWith("/") && !line.startsWith("#"))
  .map((line) => line.slice(0, -1))
const ignored = (folder) =>
  folder === ".git" ||
  IGNORED.some((name) => (name.includes("/") ? folder === name : path.basename(folder) === name))
/** The first bytes of a file, enough for its #! line. */
function start(file) {
  const fd = openSync(path.join(ROOT, file), "r")
  try {
    const bytes = Buffer.alloc(64)
    return bytes.toString("utf8", 0, readSync(fd, bytes))
  } finally {
    closeSync(fd)
  }
}
/** Every shell script of the repo, as a path from its root: a .sh file, or one whose #! runs a shell. */
function shellScripts(folder = "") {
  return readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(folder, entry.name)
    if (entry.isDirectory()) return ignored(file) ? [] : shellScripts(file)
    if (!entry.isFile()) return []
    const shell = /^#![^\n]*\b(?:ba|da|k|z)?sh\b/.test(start(file))
    return file.endsWith(".sh") || shell ? [file] : []
  })
}
/** The files a pattern names, as bash on the runner expands it. */
const expand = (pattern) =>
  execFileSync("bash", ["--noprofile", "--norc", "-c", 'compgen -G "$1" || true', "-", pattern], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean)

// shellcheck reads only the files it is given, so a new script left off its list would go unread.
test("shellcheck's list in the check holds every shell script in the repo, and nothing else", () => {
  const { run } = step("Shellcheck")
  const command = (run ?? "").replace(/\\\n/g, " ").match(/^shellcheck( .*)?$/gm) ?? []
  const patterns = command
    .flatMap((line) => line.split(/\s+/).slice(1))
    .filter((word) => word !== "" && !word.startsWith("-"))
  const scripts = shellScripts()
  // The hooks and release's forced command have no .sh: their #! says what they are.
  for (const known of [".githooks/pre-push", "deploy/host/usr/local/sbin/artisankatha-release"]) {
    assert.ok(scripts.includes(known), `${known} isn't found as a shell script`)
  }
  for (const pattern of patterns)
    assert.notDeepEqual(expand(pattern), [], `${pattern} names no file`)
  const listed = new Set(patterns.flatMap(expand))
  assert.deepEqual(
    scripts.filter((file) => !listed.has(file)),
    [],
    "shell scripts that shellcheck's list in ci.yml misses"
  )
  assert.deepEqual(
    [...listed].filter((file) => !scripts.includes(file)),
    [],
    "files on shellcheck's list that aren't shell scripts"
  )
})

/**
 * The Actionlint step as the runner runs it, in a folder of its own, with a curl that writes down the
 * address it was asked for and hands back a made-up release: an actionlint that writes down that it
 * ran, and with what settings for shellcheck. With `matching`, the step's pin is that release's own
 * SHA-256.
 */
function actionlint(t, { matching = false } = {}) {
  const made = mkdtempSync(path.join(tmpdir(), "ci-lint-"))
  t.after(() => rmSync(made, { recursive: true, force: true }))
  const bin = path.join(made, "bin")
  const release = path.join(made, "release")
  mkdirSync(bin)
  mkdirSync(release)
  const program = path.join(release, "actionlint")
  writeFileSync(
    program,
    `#!/bin/sh\necho "actionlint $* SHELLCHECK_OPTS=$SHELLCHECK_OPTS" >>"${bin}/calls"\n`
  )
  chmodSync(program, 0o755)
  const tarball = path.join(made, "release.tar.gz")
  execFileSync("tar", ["-czf", tarball, "-C", release, "actionlint"])
  const curl = `#!/bin/sh
to=""
while [ $# -gt 0 ]; do
  case "$1" in
  -o) to="$2"; shift 2 ;;
  https://*) echo "curl $1" >>"${bin}/calls"; shift ;;
  *) shift ;;
  esac
done
cat "${tarball}" >"$to"
`
  writeFileSync(path.join(bin, "curl"), curl, { mode: 0o755 })
  const { run, env: own } = step("Actionlint")
  const sha256 = createHash("sha256").update(readFileSync(tarball)).digest("hex")
  const runner = path.join(made, "runner")
  mkdirSync(runner)
  const env = { ...own, ...(matching ? { ACTIONLINT_SHA256: sha256 } : {}) }
  const ran = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", run], {
    cwd: made,
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: made, RUNNER_TEMP: runner, ...env },
    encoding: "utf8",
  })
  let calls = []
  try {
    calls = readFileSync(path.join(bin, "calls"), "utf8").trim().split("\n")
  } catch {}
  return { ...ran, said: ran.stdout + ran.stderr, calls, own }
}

test("actionlint is its release, pinned by version, and the step stops before it runs one whose SHA-256 isn't the pinned one", (t) => {
  const refused = actionlint(t)
  const { ACTIONLINT: version, ACTIONLINT_SHA256: pinned } = refused.own
  assert.match(version ?? "", /^\d+\.\d+\.\d+$/)
  assert.match(pinned ?? "", /^[0-9a-f]{64}$/)
  assert.deepEqual(refused.calls, [
    `curl https://github.com/rhysd/actionlint/releases/download/v${version}/actionlint_${version}_linux_amd64.tar.gz`,
  ])
  assert.notEqual(refused.status, 0, refused.said)
  assert.match(refused.said, /FAILED/)

  // The same step runs the program once its SHA-256 is the pinned one.
  const taken = actionlint(t, { matching: true })
  assert.equal(taken.status, 0, taken.said)
  assert.equal(taken.calls.filter((call) => call.startsWith("actionlint")).length, 1, taken.said)
})

// actionlint hands each step's script to shellcheck, which reads its settings from SHELLCHECK_OPTS.
test("actionlint reads each step's script with the shellcheck settings the shell scripts get", (t) => {
  const { env } = step("Shellcheck")
  assert.match(env.SHELLCHECK_OPTS ?? "", /^--severity=\w+$/)
  const taken = actionlint(t, { matching: true })
  assert.equal(taken.status, 0, taken.said)
  assert.ok(
    taken.calls.some((call) => call.endsWith(` SHELLCHECK_OPTS=${env.SHELLCHECK_OPTS}`)),
    taken.calls.join("\n")
  )
})
