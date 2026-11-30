import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { test } from "node:test"

import budgets from "./budgets.cjs"

// How the speed budget slows each page, from Issue 112: the CPU factor that calibrate.mjs prints,
// and what each of Lighthouse CI's two passes loads and reads (run.sh).
const { STOREFRONT_URL, PAGES, slowdownFor, urlOf } = budgets
const require = createRequire(import.meta.url)
const HOME = `${STOREFRONT_URL}/`
const SHOP = `${STOREFRONT_URL}/shop`
const PIECE = `${STOREFRONT_URL}/products/sky-blue-floral-diary`

// The rows' 4x was set on a laptop that scores about 3,000 on Lighthouse's benchmark (ADR 0045).
test("a runner faster than the laptop gets the laptop's 4x, not more", () => {
  assert.equal(slowdownFor(4437), 4)
})

test("a slower runner gets less than 4x, to a tenth", () => {
  assert.equal(slowdownFor(2109.5), 2.8)
})

test("no runner gets less than 1x", () => {
  assert.equal(slowdownFor(500), 1)
})

/** lighthouserc.cjs as Lighthouse CI reads it in the pass of one throttling method. */
function configFor(throttling) {
  process.env.LHCI_CPU_SLOWDOWN = "4"
  process.env.LHCI_THROTTLING = throttling
  const file = require.resolve("./lighthouserc.cjs")
  delete require.cache[file]
  return require(file).ci
}

test("every page loads on Lighthouse's estimate", () => {
  assert.deepEqual(configFor("simulate").collect.url, PAGES.map(urlOf))
})

test("the home, the shop and the piece's page load again, with Chrome itself slowed (ADR 0044)", () => {
  assert.deepEqual(configFor("devtools").collect.url, [
    `${HOME}#slowed`,
    `${SHOP}#slowed`,
    `${PIECE}#slowed`,
  ])
})

test("a photograph's page takes its LCP from the slowed load, and its TBT from the estimate", () => {
  const { assertMatrix } = configFor("simulate").assert
  const lines = (audit, url) =>
    assertMatrix.filter(
      (entry) => audit in entry.assertions && new RegExp(entry.matchingUrlPattern).test(url)
    ).length
  // Two lines each: a warning past the row, and a failure past the row and a quarter.
  assert.equal(lines("largest-contentful-paint", SHOP), 0)
  assert.equal(lines("largest-contentful-paint", `${SHOP}#slowed`), 2)
  assert.equal(lines("total-blocking-time", SHOP), 2)
  assert.equal(lines("total-blocking-time", `${SHOP}#slowed`), 0)
})
