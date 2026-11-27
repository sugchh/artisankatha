import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"

// A run on a pull request that Dependabot or a fork opened gets no Actions secret, and a
// Dependabot run executes the packages it updates. So a workflow that runs on pull requests
// reads no secret and no token by name, and its token can only read the repo (ADR 0023).
const folder = new URL("../.github/workflows/", import.meta.url)
const workflows = readdirSync(folder)
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, text: readFileSync(new URL(name, folder), "utf8") }))
  .filter(({ text }) => /\bpull_request/.test(text))

test("a workflow that runs on pull requests reads no secret", () => {
  assert.ok(workflows.length > 0)
  for (const { name, text } of workflows) {
    assert.doesNotMatch(text, /\bsecrets\b|github\.token/, name)
  }
})

test("a workflow that runs on pull requests has a token that only reads", () => {
  for (const { name, text } of workflows) {
    const lines = text.split("\n")
    // Every line that sets permissions, at any level and in any spelling: the top one only.
    const set = lines.filter((line) => /^\s*["']?permissions["']?\s*:/.test(line))
    assert.deepEqual(set, ["permissions:"], name)
    // The top block runs to the next line that starts in the first column.
    const start = lines.indexOf("permissions:") + 1
    const end = lines.findIndex((line, i) => i >= start && /^\S/.test(line))
    const entries = lines.slice(start, end).filter((line) => line.trim() !== "")
    assert.deepEqual(entries, ["  contents: read"], name)
  }
})
