import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// The check's jobs, which run at the same time (ADR 0142). The workflow is read as text: each job
// starts on a line with two spaces and its id, and its keys sit four spaces in.
const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")
const jobs = new Map(
  workflow
    .split(/^jobs:\n/m)[1]
    .split(/^(?= {2}[a-z][\w-]*:$)/m)
    .filter((block) => /^ {2}[a-z]/.test(block))
    .map((block) => [block.match(/^ {2}([\w-]+):$/m)[1], block])
)
/** The value of a job's own key, four spaces in, so never a key of one of its steps. */
const key = (id, name) => jobs.get(id)?.match(new RegExp(`^ {4}${name}: (.+)$`, "m"))?.[1]
/** The values of a job's matrix key, eight spaces in, right under `matrix:`. */
const matrixOf = (id, name) =>
  (jobs.get(id)?.match(new RegExp(`^ {6}matrix:\n {8}${name}: \\[(.+)\\]$`, "m"))?.[1] ?? "")
    .split(", ")
    .map((item) => item.replace(/"/g, ""))
const others = [...jobs.keys()].filter((id) => id !== "check")

// A job that check doesn't wait for could fail, and the pull request would still read green. A
// check that a cancel skips reads green too: GitHub counts a skipped job as a pass.
test("check waits for every other job, and runs always", () => {
  assert.deepEqual(key("check", "needs"), `[${others.join(", ")}]`)
  assert.equal(key("check", "if"), "${{ always() }}")
})

// The step itself, run as the runner runs it, with what GitHub's expressions write into its env for
// the jobs that check waits for.
test("check is red when a job failed or was cancelled, and green when the scope skipped a slow one", () => {
  const block = jobs.get("check")
  assert.match(block, /^ {10}SCOPE: \$\{\{ needs\.scope\.result \}\}$/m)
  assert.match(block, /^ {10}QUICK: \$\{\{ needs\.quick\.result \}\}$/m)
  assert.match(block, /^ {10}RESULTS: \$\{\{ join\(needs\.\*\.result, ' '\) \}\}$/m)
  const script = block.match(/^ {8}run: \|\n((?: {10}.*\n?)+)/m)[1].replace(/^ {10}/gm, "")
  const needs = key("check", "needs").slice(1, -1).split(", ")
  /** Whether check ends green when that job ended so and every other one passed. */
  const green = (job, result) => {
    const resultOf = (id) => (id === job ? result : "success")
    const env = {
      PATH: process.env.PATH,
      SCOPE: resultOf("scope"),
      QUICK: resultOf("quick"),
      RESULTS: needs.map(resultOf).join(" "),
    }
    return spawnSync("bash", ["--noprofile", "--norc", "-e", "-c", script], { env }).status === 0
  }
  for (const id of others) {
    assert.equal(green(id, "success"), true, id)
    assert.equal(green(id, "failure"), false, id)
    assert.equal(green(id, "cancelled"), false, id)
    assert.equal(green(id, "skipped"), !["scope", "quick"].includes(id), id)
  }
})

// The scope job holds the audit, so no job installs a package before it passes (ADR 0014).
test("every job but the scope waits for the scope, which installs nothing", () => {
  assert.ok(jobs.has("scope"))
  assert.doesNotMatch(jobs.get("scope") ?? "", /npm (ci|install)/)
  for (const id of others.filter((id) => id !== "scope")) {
    assert.equal(key(id, "needs"), "scope", id)
  }
})

// A missing output, as on a main whose script doesn't write it yet, runs the job (ADR 0162).
test("a job the scope can skip runs unless its output says false", () => {
  const outputs = { backend: "tests", browser: "tests", speed: "speed", images: "images" }
  for (const [id, output] of Object.entries(outputs)) {
    assert.equal(key(id, "if"), `needs.scope.outputs.${output} != 'false'`, id)
  }
})

test("every job ends within a limit of its own, 25 minutes at most", () => {
  for (const id of jobs.keys()) {
    const minutes = Number(key(id, "timeout-minutes"))
    assert.ok(minutes > 0 && minutes <= 25, `${id}: ${key(id, "timeout-minutes")}`)
  }
})

// GitHub cancels a matrix's other jobs when one fails, unless fail-fast is off. Off, a failed job
// fails alone, and gh run rerun --failed runs only it again.
test("a job of a matrix that fails leaves the others running", () => {
  for (const [id, block] of jobs) {
    if (/^ {6}matrix:$/m.test(block)) assert.match(block, /^ {6}fail-fast: false$/m, id)
  }
})

// The image check (ADR 0162) is the one command that the Mac runs, and it starts its own databases.
// So the job starts none, and no step of it can sign in to a registry or push an image.
test("the image check's job runs the Mac's command, on the lockfile's packages and browser, with no other step and no new action", () => {
  /** The values of a key of the job's steps, also where it is a step's first. */
  const steps = (name) =>
    [...(jobs.get("images") ?? "").matchAll(new RegExp(`^ {6}[- ] ${name}: (.+)$`, "gm"))].map(
      ([, value]) => value
    )
  assert.deepEqual(steps("run"), [
    "npm ci",
    "npx --no-install playwright install --with-deps chromium",
    "npm run test:images",
  ])
  const actions = steps("uses")
  assert.ok(actions.length > 0)
  for (const action of actions) assert.ok(jobs.get("quick").includes(`uses: ${action}\n`), action)
})

// Jest runs shard i of n with --shard=i/n. A shard left out of the list would skip its test files.
test("the backend's shards are 1 to n of n, so every test file runs", () => {
  const shards = matrixOf("backend", "shard")
  assert.deepEqual(
    shards,
    shards.map((_, i) => `${i + 1}/${shards.length}`)
  )
  assert.match(jobs.get("backend") ?? "", /^ {6}JEST_SHARD: \$\{\{ matrix\.shard \}\}$/m)
  assert.match(jobs.get("backend") ?? "", /--shard="\$JEST_SHARD"$/m)
})

// A checkout that keeps its token leaves it in the runner's git settings, where any later step of
// the pull request's code could read it.
test("every checkout keeps no token", () => {
  const checkouts = workflow.match(/uses: actions\/checkout@/g) ?? []
  const without = workflow.match(/^ {10}persist-credentials: false$/gm) ?? []
  assert.ok(checkouts.length > 0)
  assert.equal(without.length, checkouts.length)
})
