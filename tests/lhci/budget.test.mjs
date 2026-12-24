import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { test } from "node:test"

import budgets from "./budgets.cjs"

// How the speed budget slows each page, from Issue 112: the CPU factor that calibrate.mjs prints,
// and what each of Lighthouse CI's two passes loads and reads (run.sh).
const {
  STOREFRONT_URL,
  PAGES,
  lcpFromSlowedLoad,
  pagesOfPart,
  secondsOf,
  slowdownFor,
  slowedUrlOf,
  urlOf,
} = budgets
const require = createRequire(import.meta.url)
const HOME = `${STOREFRONT_URL}/`
const SHOP = `${STOREFRONT_URL}/shop`
const CRAFT = `${STOREFRONT_URL}/crafts/kantha`
const PIECE = `${STOREFRONT_URL}/products/sky-blue-floral-diary`
const SEARCH = `${STOREFRONT_URL}/search?q=kantha`
const BAG = `${STOREFRONT_URL}/bag`
const ORDER = `${STOREFRONT_URL}/order/confirmed/1`
const ACCOUNT = `${STOREFRONT_URL}/account`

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
function configFor(throttling, part) {
  process.env.LHCI_CPU_SLOWDOWN = "4"
  process.env.LHCI_THROTTLING = throttling
  if (part) process.env.LHCI_PART = part
  else delete process.env.LHCI_PART
  const file = require.resolve("./lighthouserc.cjs")
  delete require.cache[file]
  return require(file).ci
}

test("every page loads on Lighthouse's estimate", () => {
  assert.deepEqual(configFor("simulate").collect.url, PAGES.map(urlOf))
})

// Every page streams in behind the loader (ADR 0159).
test("every page loads again, with Chrome itself slowed (ADR 0044)", () => {
  assert.deepEqual(configFor("devtools").collect.url, [
    `${HOME}#slowed`,
    `${SHOP}#slowed`,
    `${CRAFT}#slowed`,
    `${PIECE}#slowed`,
    `${SEARCH}#slowed`,
    `${BAG}#slowed`,
    `${ORDER}#slowed`,
    `${STOREFRONT_URL}/order/view#slowed`,
    `${STOREFRONT_URL}/login#slowed`,
    `${STOREFRONT_URL}/register#slowed`,
    `${STOREFRONT_URL}/register/confirm#slowed`,
    `${STOREFRONT_URL}/forgot-password#slowed`,
    `${STOREFRONT_URL}/reset-password#slowed`,
    `${ACCOUNT}#slowed`,
    `${ACCOUNT}/addresses#slowed`,
    `${ACCOUNT}/addresses/new#slowed`,
    `${ACCOUNT}/details#slowed`,
    `${STOREFRONT_URL}/about#slowed`,
    `${STOREFRONT_URL}/policies/delivery-and-returns#slowed`,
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

// Pull request 228's check read the order's page at 2,543, 2,561 and 2,595 ms on the estimate:
// React shows what streams in 300 ms after the first paint, and by then the scripts had run.
test("a page that streams takes its LCP from the slowed load, and its TBT from the estimate", () => {
  const { assertMatrix } = configFor("simulate").assert
  const lines = (audit, url) =>
    assertMatrix.filter(
      (entry) => audit in entry.assertions && new RegExp(entry.matchingUrlPattern).test(url)
    ).length
  assert.equal(lines("largest-contentful-paint", ORDER), 0)
  assert.equal(lines("largest-contentful-paint", `${ORDER}#slowed`), 2)
  assert.equal(lines("total-blocking-time", ORDER), 2)
  assert.equal(lines("total-blocking-time", `${ORDER}#slowed`), 0)
})

// Chrome shares the runner's two CPUs with the stack, which only ever adds blocking time to a
// load. Pull request 129 failed twice on the piece's page with two loads of three near 280 ms and
// the third near 120 ms (ADR 0054).
test("blocking time is read from the best of three loads, and LCP from their median", () => {
  const { assertMatrix } = configFor("simulate").assert
  const methods = (audit) => [
    ...new Set(
      assertMatrix
        .filter((entry) => audit in entry.assertions)
        .map((entry) => entry.assertions[audit][1].aggregationMethod)
    ),
  ]
  assert.deepEqual(methods("total-blocking-time"), ["optimistic"])
  assert.deepEqual(methods("largest-contentful-paint"), ["median"])
  assert.deepEqual(methods("cumulative-layout-shift"), ["median"])
})

test("the piece's blocking time still warns past 200 ms and fails past 250 ms", () => {
  const { assertMatrix } = configFor("simulate").assert
  const lines = assertMatrix
    .filter(
      (entry) =>
        "total-blocking-time" in entry.assertions &&
        new RegExp(entry.matchingUrlPattern).test(PIECE)
    )
    .map((entry) => entry.assertions["total-blocking-time"])
    .map(([level, { maxNumericValue }]) => [level, maxNumericValue])
  assert.deepEqual(lines, [
    ["warn", 200],
    ["error", 250],
  ])
})

// GitHub runs the speed budget as the parts its workflow lists, a job each (ADR 0142).
const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8")
const PARTS = workflow
  .match(/^ {8}part: \[(.+)\]$/m)[1]
  .split(", ")
  .map((part) => part.replace(/"/g, ""))
const parts = PARTS.map((part) => pagesOfPart(PAGES, part))

test("the workflow's parts load every row once, each in the budget's order", () => {
  assert.deepEqual(
    parts.flat().sort((a, b) => PAGES.indexOf(a) - PAGES.indexOf(b)),
    PAGES
  )
  for (const part of parts) {
    assert.deepEqual(
      part,
      PAGES.filter((page) => part.includes(page))
    )
  }
})

// run.sh's second pass loads the part's rows with a photograph or a stream, and Lighthouse CI
// stops on a pass with no address.
test("every part has a row to load with Chrome slowed", () => {
  for (const [i, part] of parts.entries()) assert.ok(part.some(lcpFromSlowedLoad), PARTS[i])
})

test("a part's passes load its own rows, and its assertions name no other row", () => {
  const part = pagesOfPart(PAGES, "2/4")
  assert.deepEqual(configFor("simulate", "2/4").collect.url, part.map(urlOf))
  assert.deepEqual(
    configFor("devtools", "2/4").collect.url,
    part.filter(lcpFromSlowedLoad).map(slowedUrlOf)
  )
  const others = PAGES.filter((page) => !part.includes(page)).map(urlOf)
  for (const { matchingUrlPattern } of configFor("simulate", "2/4").assert.assertMatrix) {
    if (matchingUrlPattern === ".*") continue
    assert.ok(!others.some((url) => new RegExp(matchingUrlPattern).test(url)), matchingUrlPattern)
  }
})

test("with no part named every row loads, and a part that isn't one of n is refused", () => {
  assert.equal(pagesOfPart(PAGES, undefined), PAGES)
  for (const named of ["0/4", "5/4", "2", "two", "1/0"]) {
    assert.throws(() => pagesOfPart(PAGES, named), /LHCI_PART is/, named)
  }
})
