import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// GitHub runs the browser tests in the groups of projects its workflow lists, a job each, with a
// stack of its own (ADR 0142). Playwright's --list names every test a run would start, after its
// project, and starts no server.
const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8")
const GROUPS = workflow.match(/^ {8}projects: \[(.+)\]$/m)[1].split(", ")

/** Each test that a run of the group would start, as "[project] › file:line:column › title". */
function listed(group, ...options) {
  const out = execFileSync("npx", ["--no-install", "playwright", "test", "--list", ...options], {
    cwd: import.meta.dirname,
    env: { ...process.env, E2E_PROJECTS: group ?? "" },
    encoding: "utf8",
    // Playwright's error goes into the thrown error's message, not into the test's log.
    stdio: ["ignore", "pipe", "pipe"],
  })
  return out.split("\n").filter((line) => line.startsWith("  ["))
}
const projectOf = (line) => line.match(/^ {2}\[(\w+)\]/)[1]

test("the workflow's groups list every test once, each only its own projects' tests", () => {
  const all = listed()
  assert.ok(all.length > 0)
  const byGroup = GROUPS.map((group) => [group.split(" "), listed(group)])
  assert.deepEqual(byGroup.flatMap(([, lines]) => lines).sort(), all.sort())
  for (const [names, lines] of byGroup) {
    for (const line of lines) assert.ok(names.includes(projectOf(line)), `${names}: ${line}`)
  }
})

// Playwright's --no-deps drops every dependency, so pause could run beside bag on one stack. A
// group drops only those outside it: pause still waits for revalidate, and revalidate for bag.
test("a group keeps the dependencies inside it", () => {
  const projects = new Set(listed("bag revalidate pause", "--project=pause").map(projectOf))
  assert.deepEqual([...projects].sort(), ["bag", "pause", "revalidate"])
})

test("a group that names no project of the config stops the run", () => {
  assert.throws(() => listed("bag nope"), /E2E_PROJECTS names no project nope/)
})
