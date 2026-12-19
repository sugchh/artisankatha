// Holds scripts/check-image-tree.mjs, the backend image's lockfile check (ADR 0146), to what it
// must catch: a package at another version than the lockfile's, and one where the lockfile places
// nothing. It runs under node:test, outside the image's build, on throwaway trees.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, test } from "node:test"

import { treeMismatches } from "./check-image-tree.mjs"

const roots = []
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })))

// A workspace root with a lockfile giving `locked` (path to version, or to the entry itself) and
// the packages of `installed` (path to version) on disk.
function tree(locked, installed) {
  const root = mkdtempSync(path.join(tmpdir(), "image-tree-"))
  roots.push(root)
  const packages = { "": { name: "artisankatha" } }
  for (const [at, entry] of Object.entries(locked)) {
    packages[at] = typeof entry === "string" ? { version: entry } : entry
  }
  writeFileSync(
    path.join(root, "package-lock.json"),
    JSON.stringify({ lockfileVersion: 3, packages })
  )
  for (const [at, version] of Object.entries(installed)) {
    mkdirSync(path.join(root, at), { recursive: true })
    writeFileSync(
      path.join(root, at, "package.json"),
      JSON.stringify({ name: path.basename(at), version })
    )
  }
  return root
}

test("passes a tree installed as the lockfile gives it", () => {
  const packages = {
    "node_modules/zod": "4.6.7",
    "node_modules/@medusajs/framework": "2.23.1",
    "node_modules/@babel/generator/node_modules/@babel/parser": "8.1.2",
    "node_modules/@babel/generator": "8.1.2",
  }
  assert.deepEqual(treeMismatches(tree(packages, packages)), [])
})

test("names a package installed at another version than the lockfile's", () => {
  const root = tree(
    { "node_modules/sharp": "0.35.6", "node_modules/ioredis": "5.11.1" },
    { "node_modules/sharp": "0.35.7", "node_modules/ioredis": "5.11.1" }
  )
  assert.deepEqual(treeMismatches(root), ["node_modules/sharp 0.35.7, locked at 0.35.6"])
})

test("names a package where the lockfile places nothing", () => {
  const root = tree(
    { "node_modules/@emnapi/runtime": "1.11.3" },
    {
      "node_modules/@emnapi/runtime": "1.11.3",
      "node_modules/@emnapi/runtime/node_modules/tslib": "2.9.1",
    }
  )
  assert.deepEqual(treeMismatches(root), [
    "node_modules/@emnapi/runtime/node_modules/tslib 2.9.1, not in the lockfile",
  ])
})

test("reads what the lockfile nests under a workspace and passes over the workspace links", () => {
  const root = tree(
    {
      "node_modules/@types/node": "26.6.6",
      "node_modules/@artisankatha/storefront": { resolved: "apps/storefront", link: true },
      "apps/storefront": "0.0.0",
      "apps/storefront/node_modules/@types/node": "24.19.4",
    },
    {
      "node_modules/@types/node": "26.6.6",
      "apps/storefront": "0.0.0",
      "apps/storefront/node_modules/@types/node": "24.20.0",
    }
  )
  mkdirSync(path.join(root, "node_modules/@artisankatha"))
  symlinkSync("../../apps/storefront", path.join(root, "node_modules/@artisankatha/storefront"))
  assert.deepEqual(treeMismatches(root), [
    "apps/storefront/node_modules/@types/node 24.20.0, locked at 24.19.4",
  ])
})
