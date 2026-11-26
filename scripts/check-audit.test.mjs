import assert from "node:assert/strict"
import { test } from "node:test"
import { judge } from "./check-audit.mjs"

const url = "https://github.com/advisories/GHSA-fc5q-39xc-vjpf"
const report = (severity) => ({
  vulnerabilities: {
    picomatch: { via: [{ name: "picomatch", severity, title: "A glob blocks Node", url }] },
    micromatch: { via: ["picomatch"] },
  },
})
const exception = { advisory: "GHSA-fc5q-39xc-vjpf", reason: "No fix yet", ends: "2026-12-31" }

test("a moderate advisory doesn't stop the check", () => {
  assert.deepEqual(judge(report("moderate"), [], "2026-11-27"), [])
})

test("a high advisory stops the check, with its id and package", () => {
  assert.deepEqual(judge(report("high"), [], "2026-11-27"), [
    "GHSA-fc5q-39xc-vjpf (high, picomatch): A glob blocks Node",
  ])
})

test("an exception lets a critical advisory through until the day it ends", () => {
  assert.deepEqual(judge(report("critical"), [exception], "2026-12-31"), [])
  assert.equal(judge(report("critical"), [exception], "2027-01-01").length, 1)
})

test("an audit that couldn't run never passes", () => {
  assert.equal(judge({ message: "request failed", error: {} }, [], "2026-11-27").length, 1)
})
