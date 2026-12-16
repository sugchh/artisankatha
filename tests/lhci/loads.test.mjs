import assert from "node:assert/strict"
import { test } from "node:test"

import { loadLines } from "./loads.mjs"

// A report as Lighthouse writes it, with only what loads.mjs reads.
const report = (url, lcp, tbt, cls, bytes) => ({
  requestedUrl: url,
  audits: {
    "largest-contentful-paint": { numericValue: lcp },
    "total-blocking-time": { numericValue: tbt },
    "cumulative-layout-shift": { numericValue: cls },
    "resource-summary": { details: { items: [{ resourceType: "total", transferSize: bytes }] } },
  },
})

test("a page's loads share one line, in the order they ran", () => {
  const [line] = loadLines([
    report("http://localhost:3000/shop", 3221.4, 50.2, 0, 542_720),
    report("http://localhost:3000/shop", 3368, 41, 0.004, 542_720),
    report("http://localhost:3000/shop", 3660, 36, 0, 542_721),
  ])
  assert.deepEqual(line.split(/ {2,}/), [
    "/shop",
    "LCP 3221 3368 3660",
    "TBT 50 41 36",
    "CLS 0.00 0.00 0.00",
    "KB 530 530 530",
  ])
})

test("a load with Chrome slowed has a line of its own", () => {
  const lines = loadLines([
    report("http://localhost:3000/", 3050, 48, 0, 1024),
    report("http://localhost:3000/#slowed", 1791, 108, 0, 1024),
    report("http://localhost:3000/?q=kantha#slowed", 1736, 61, 0, 1024),
  ])
  assert.deepEqual(
    lines.map((line) => line.split(" ")[0]),
    ["/", "/#slowed", "/?q=kantha#slowed"]
  )
})

test("a load Lighthouse couldn't finish prints NaN, and the lines go on", () => {
  const [line] = loadLines([{ requestedUrl: "http://localhost:3000/bag", audits: {} }])
  assert.deepEqual(line.split(/ {2,}/), ["/bag", "LCP NaN", "TBT NaN", "CLS NaN", "KB NaN"])
})
