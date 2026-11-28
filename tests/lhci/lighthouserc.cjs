const path = require("node:path")

const { chromium } = require("@playwright/test")

// The speed budget, from the old repo's tests/lhci/lighthouserc.cjs: Lighthouse CI loads each
// page of budgets.cjs three times on the browser tests' stack, and fails a row whose median goes
// over. The profile is Lighthouse's mobile preset: an emulated Moto G Power on slow 4G (150 ms
// round trip, about 1.6 Mbps down), with the CPU slowed to that phone's speed on whatever host
// runs it (calibrate.mjs).
//
// The throttling is simulated in the check, the owner's choice (ADR 0026): Lighthouse loads the
// page at full speed and works out what that phone would paint, in about 10 s a run. The old repo
// applied it instead (its ADR-112): Chrome itself is slowed while the page loads, which is closer
// to the phone and takes about 27 s a run, too long for the check's 10 minutes. On the Mac,
// LHCI_THROTTLING=devtools applies it.
//
// The browser is the Chromium that the browser tests pin through Playwright, launched without
// its sandbox as Playwright launches it: it loads this stack's pages and nothing else. Lighthouse
// CI starts the stack with stack.sh and stops it after the runs. It launches the browser once
// through Puppeteer, so session.cjs can sign a row in before each load. Two lines that no
// assertion here can read come from the reports after the runs: lcp-image.mjs weighs the images,
// and own-script.mjs each row's JavaScript.
const { KB, PAGES, thirdPartyLine, urlOf } = require("./budgets.cjs")

// The CPU slowdown that makes this host the phone the rows mean, measured by calibrate.mjs just
// before the runs (the old ADR-128): 4x on the laptop the rows were set on, less on a slower
// runner. The network profile stays the mobile preset's on every host.
const cpuSlowdownMultiplier = Number(process.env.LHCI_CPU_SLOWDOWN)
if (!(cpuSlowdownMultiplier >= 1)) {
  throw new Error(
    "LHCI_CPU_SLOWDOWN is not set: run the budget check as `npm run test:lhci`, which calibrates the host first"
  )
}

// Simulated unless LHCI_THROTTLING says devtools, and nothing else.
const throttlingMethod = process.env.LHCI_THROTTLING ?? "simulate"
if (!["simulate", "devtools"].includes(throttlingMethod)) {
  throw new Error(`LHCI_THROTTLING is ${throttlingMethod}: leave it unset, or set it to devtools`)
}

const exactly = (url) => `^${url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`
const median = (maxNumericValue, level = "error") => [
  level,
  { maxNumericValue, aggregationMethod: "median" },
]

// The two lab timings vary with the shared runner, while the bytes, the layout shift and the
// fonts don't. Past its row a timing is a warning, and it fails the check only past the row and
// a quarter (the old ADR-128): a 2.0 s LCP fails past 2.5 s, the target for real visits, and a
// 200 ms TBT past 250 ms.
const TIMING_SLACK = 1.25
const timing = (budget) => median(Math.round(budget * TIMING_SLACK))

module.exports = {
  ci: {
    collect: {
      url: PAGES.map(urlOf),
      numberOfRuns: 3,
      // stack.sh starts the backend, then the storefront, which prints "Ready in" last.
      startServerCommand: "sh stack.sh",
      startServerReadyPattern: "Ready in",
      startServerReadyTimeout: 240_000,
      chromePath: chromium.executablePath(),
      // Lighthouse CI requires the script relative to the working directory, and drives the
      // browser with the puppeteer-core that package.json names: its docs ask for Puppeteer.
      puppeteerScript: path.relative(process.cwd(), path.join(__dirname, "session.cjs")),
      puppeteerLaunchOptions: { args: ["--no-sandbox"] },
      settings: {
        onlyCategories: ["performance"],
        throttlingMethod,
        throttling: { cpuSlowdownMultiplier },
      },
    },
    assert: {
      assertMatrix: [
        // Every row shares its CLS and the font line.
        {
          matchingUrlPattern: ".*",
          assertions: {
            "cumulative-layout-shift": median(0.05),
            "resource-summary:font:count": median(5),
            "resource-summary:font:size": median(84 * KB),
          },
        },
        ...PAGES.map((page) => ({
          matchingUrlPattern: exactly(urlOf(page)),
          assertions: {
            "largest-contentful-paint": median(page.lcp ?? 2000, "warn"),
            "total-blocking-time": median(page.tbt ?? 200, "warn"),
          },
        })),
        ...PAGES.map((page) => ({
          matchingUrlPattern: exactly(urlOf(page)),
          assertions: {
            "largest-contentful-paint": timing(page.lcp ?? 2000),
            "total-blocking-time": timing(page.tbt ?? 200),
            "resource-summary:third-party:count": median(thirdPartyLine(page).requests),
            "resource-summary:third-party:size": median(thirdPartyLine(page).size * KB),
            "resource-summary:total:size": median(page.transfer * KB),
          },
        })),
      ],
    },
  },
}
