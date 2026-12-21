import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// npm refuses to install or run the repo's scripts on a Node older than the release .nvmrc names,
// or of another major (ADR 0002), so a wrong Node stops before it gets far.
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8")

test("npm refuses any Node but the release .nvmrc names or a later one of its major", () => {
  const { runtime } = JSON.parse(read("package.json")).devEngines
  // .nvmrc names a minor release, as 24.22.
  const release = read(".nvmrc").trim()
  assert.deepEqual(runtime, { name: "node", version: `^${release}.0`, onFail: "error" })
})
