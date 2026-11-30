import { chromium } from "@playwright/test"
import { pageFunctions } from "lighthouse/core/lib/page-functions.js"

import budgets from "./budgets.cjs"

// The CPU calibration, from the old repo's tests/lhci/calibrate.mjs (its ADR-128). Lighthouse
// slows the host's own CPU by a factor, in Chrome or in its simulation, so one factor makes a
// slower phone of a slower host. The rows' 4x was set on a laptop, and the same 4x on GitHub's
// two-CPU runner failed total blocking time on pages that passed on the laptop. So this script
// scores the host with Lighthouse's own benchmark, in Playwright's Chromium, and prints the
// factor that budgets.cjs gives for that score; lighthouserc.cjs applies it.
const { PHONE_BENCHMARK, slowdownFor } = budgets
const RUNS = 5

const benchmark = `(${pageFunctions.computeBenchmarkIndex.toString()})()`
const browser = await chromium.launch({ args: ["--no-sandbox"] })
try {
  const page = await browser.newPage()
  const scores = []
  for (let run = 0; run < RUNS; run++) scores.push(await page.evaluate(benchmark))
  const score = scores.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)]
  const slowdown = slowdownFor(score)
  console.error(
    `calibrate: benchmarkIndex ${score} (median of ${scores.join(", ")}): a ${slowdown}x CPU slowdown, for the phone of about ${PHONE_BENCHMARK} and never more than the laptop's 4x`
  )
  process.stdout.write(String(slowdown))
} finally {
  await browser.close()
}
