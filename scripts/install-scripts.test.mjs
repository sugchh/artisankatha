import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// No dependency's install script runs unless package.json allows it (ADR 0015).
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
const decided = JSON.parse(read("package.json")).allowScripts ?? {}
const locked = Object.entries(JSON.parse(read("package-lock.json")).packages)

test("npm stops an install on a script that nobody decided about", () => {
  assert.match(read(".npmrc"), /^strict-allow-scripts=true$/m)
})

test("every package with an install script is denied", () => {
  const scripted = locked.filter(([, entry]) => entry.hasInstallScript)
  const names = scripted.map(([path]) => path.split("node_modules/").at(-1))
  assert.deepEqual(
    names.filter((name) => decided[name] !== false),
    []
  )
})
