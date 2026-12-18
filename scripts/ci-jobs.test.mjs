import assert from "node:assert/strict"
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

// The scope job holds the audit, so no job installs a package before it passes (ADR 0014).
test("every job but the scope waits for the scope, which installs nothing", () => {
  assert.ok(jobs.has("scope"))
  assert.doesNotMatch(jobs.get("scope") ?? "", /npm (ci|install)/)
  for (const id of others.filter((id) => id !== "scope")) {
    assert.equal(key(id, "needs"), "scope", id)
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
