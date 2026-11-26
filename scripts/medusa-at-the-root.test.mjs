import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// Medusa's packages find each other, and Admin's page finds its plugins, only while each of
// them sits in the root's node_modules. An update can move them into a workspace (ADR 0017).
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"))

test("every package of Medusa sits in the root's node_modules", () => {
  const moved = Object.keys(lock.packages).filter((path) => {
    const name = path.split("node_modules/").at(-1)
    return name.startsWith("@medusajs/") && path !== `node_modules/${name}`
  })
  assert.deepEqual(moved, [])
})
