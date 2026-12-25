import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// Admin's widgets run inside Medusa's dashboard and share its packages (ADR 0113). React Query is
// the sharpest case: a widget's useQuery finds the dashboard's QueryClient only while one copy of
// React Query exists. The About editor's useBlocker finds the dashboard's router the same way (ADR
// 0175). So the backend names each package its widgets import at the version the dashboard pins, and
// the lockfile holds one copy of each, at the root.
const read = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"))
const backend = read("apps/backend/package.json")
const lock = read("package-lock.json")
const dashboard = lock.packages["node_modules/@medusajs/dashboard"]

const SHARED_WITH_THE_DASHBOARD = [
  "@medusajs/icons",
  "@medusajs/js-sdk",
  "@medusajs/ui",
  "@tanstack/react-query",
  "react-router-dom",
]

test("the backend names each package its widgets share with the dashboard, at the dashboard's version", () => {
  for (const name of SHARED_WITH_THE_DASHBOARD) {
    assert.equal(backend.devDependencies[name], dashboard.dependencies[name], name)
  }
})

test("the lockfile holds one copy of each, and of React, at the root", () => {
  for (const name of [...SHARED_WITH_THE_DASHBOARD, "react", "react-dom"]) {
    const copies = Object.keys(lock.packages).filter((path) =>
      path.endsWith(`node_modules/${name}`)
    )
    assert.deepEqual(copies, [`node_modules/${name}`], name)
  }
})
