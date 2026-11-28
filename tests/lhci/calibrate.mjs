import { chromium } from "@playwright/test"
import { pageFunctions } from "lighthouse/core/lib/page-functions.js"

// The CPU calibration, from the old repo's tests/lhci/calibrate.mjs (its ADR-128). Lighthouse
// slows the host's own CPU by a factor, in Chrome or in its simulation, so one factor makes a
// slower phone of a slower host. The rows' 4x was set on a laptop that scores about 3,000 on
// Lighthouse's benchmark as this script runs it, and the same 4x on GitHub's two-CPU runner
// failed total blocking time on pages that passed on the laptop. So this script scores the host
// with Lighthouse's own benchmark, in Playwright's Chromium, and prints the factor that slows
// this host to that phone; lighthouserc.cjs applies it. A host faster than the laptop gets more
// than 4x, a slower one less, and none less than 1x.
const LAPTOP_BENCHMARK = 3000
const LAPTOP_SLOWDOWN = 4
const PHONE_BENCHMARK = LAPTOP_BENCHMARK / LAPTOP_SLOWDOWN
const RUNS = 5

const benchmark = `(${pageFunctions.computeBenchmarkIndex.toString()})()`
const browser = await chromium.launch({ args: ["--no-sandbox"] })
try {
  const page = await browser.newPage()
  const scores = []
  for (let run = 0; run < RUNS; run++) scores.push(await page.evaluate(benchmark))
  const score = scores.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)]
  const slowdown = Math.max(1, Math.round((score / PHONE_BENCHMARK) * 10) / 10)
  console.error(
    `calibrate: benchmarkIndex ${score} (median of ${scores.join(", ")}): a ${slowdown}x CPU slowdown emulates the phone of about ${PHONE_BENCHMARK} that the rows' 4x made of the laptop`
  )
  process.stdout.write(String(slowdown))
} finally {
  await browser.close()
}
