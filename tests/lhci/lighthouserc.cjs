const path = require("node:path")

const { chromium } = require("@playwright/test")

// The speed budget, from the old repo's tests/lhci/lighthouserc.cjs: Lighthouse CI loads each
// page of budgets.cjs three times on the browser tests' stack, and fails a row whose median goes
// over. The profile is Lighthouse's mobile preset: an emulated Moto G Power on slow 4G (150 ms
// round trip, about 1.6 Mbps down), with the CPU slowed to that phone's speed on whatever host
// runs it (calibrate.mjs).
//
// run.sh loads the pages in two passes, and LHCI_THROTTLING tells this file which pass it is. The
// first loads every row on Lighthouse's simulated phone (ADR 0026): Lighthouse loads the page at
// full speed and works out what that phone would paint, in about 10 s a run. That estimate counts
// every script that ran before the largest paint, so it read the shop at 2.4 s where Chrome
// slowed paints it at 1.5 s. So the second pass loads each page whose largest paint is a
// photograph, or streams in behind a skeleton, again at its #slowed address, with the throttling
// applied as the old repo applied it (its ADR-112): Chrome itself is slowed while the page loads,
// in about 22 s a run. That page's LCP comes from the second pass, and every other number from the
// first (ADR 0044, ADR 0101).
//
// The browser is the Chromium that the browser tests pin through Playwright, launched without
// its sandbox as Playwright launches it: it loads this stack's pages and nothing else. Lighthouse
// CI starts the stack with stack.sh and stops it after the runs. It launches the browser once
// through Puppeteer, so session.cjs can sign a row in before each load. Two lines that no
// assertion here can read come from the reports after the runs: lcp-image.mjs weighs the images,
// and own-script.mjs each row's JavaScript.
const {
  KB,
  PAGES,
  lcpFromSlowedLoad,
  pagesOfPart,
  slowedUrlOf,
  thirdPartyRequests,
  urlOf,
} = require("./budgets.cjs")

// The part LHCI_PART names, or every row (ADR 0142).
const pages = pagesOfPart(PAGES, process.env.LHCI_PART)

// The CPU slowdown that makes this host the phone the rows mean, measured by calibrate.mjs just
// before the runs (the old ADR-128): 4x on the laptop the rows were set on, less on a slower
// runner. The network profile stays the mobile preset's on every host.
const cpuSlowdownMultiplier = Number(process.env.LHCI_CPU_SLOWDOWN)
if (!(cpuSlowdownMultiplier >= 1)) {
  throw new Error(
    "LHCI_CPU_SLOWDOWN is not set: run the budget check as `npm run test:lhci`, which calibrates the host first"
  )
}

// The pass: simulated unless LHCI_THROTTLING says devtools, and nothing else. The simulated pass
// loads each of the run's rows, and the devtools pass each one with `photo` or `streams` at its
// #slowed address.
const throttlingMethod = process.env.LHCI_THROTTLING ?? "simulate"
if (!["simulate", "devtools"].includes(throttlingMethod)) {
  throw new Error(`LHCI_THROTTLING is ${throttlingMethod}: leave it unset, or set it to devtools`)
}
const urls =
  throttlingMethod === "devtools"
    ? pages.filter(lcpFromSlowedLoad).map(slowedUrlOf)
    : pages.map(urlOf)

const exactly = (url) => `^${url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`
const median = (maxNumericValue, level = "error") => [
  level,
  { maxNumericValue, aggregationMethod: "median" },
]

// Blocking time is read from the best of a page's three loads (ADR 0054). Next.js, Medusa and
// Postgres share the runner's two CPUs with Chrome, and when one of them works in the middle of a
// load, a task on the page runs longer. That noise only ever adds, so the lowest of the three is
// the nearest to the page's own cost, and a page that really blocks longer raises all three.
const best = (maxNumericValue, level = "error") => [
  level,
  { maxNumericValue, aggregationMethod: "optimistic" },
]

// The two lab timings vary with the shared runner, while the bytes, the layout shift and the
// fonts don't. Past its row a timing is a warning, and it fails the check only past the row and
// a quarter (the old ADR-128): a 2.0 s LCP fails past 2.5 s, the target for real visits, and a
// 200 ms TBT past 250 ms.
const TIMING_SLACK = 1.25
const past = (budget) => Math.round(budget * TIMING_SLACK)

// The load whose LCP a row is held to: a photograph's page and a page that streams at its slowed
// load, every other page on the estimate. The TBT and the bytes of every row come from the
// estimate.
const lcpUrlOf = (page) => (lcpFromSlowedLoad(page) ? slowedUrlOf(page) : urlOf(page))

module.exports = {
  ci: {
    collect: {
      url: urls,
      numberOfRuns: 3,
      // stack.sh starts the backend, then the storefront, which prints "Ready in" last.
      startServerCommand: "sh stack.sh",
      startServerReadyPattern: "Ready in",
      startServerReadyTimeout: 240_000,
      chromePath: chromium.executablePath(),
      // Lighthouse CI requires the script relative to the working directory, and drives the
      // browser with the puppeteer-core that package.json names: its docs ask for Puppeteer.
      puppeteerScript: path.relative(process.cwd(), path.join(__dirname, "session.cjs")),
      // To this browser the visitor count's host has no address, so a load never reaches Cloudflare
      // (ADR 0151).
      puppeteerLaunchOptions: {
        args: ["--no-sandbox", "--host-resolver-rules=MAP static.cloudflareinsights.com ~NOTFOUND"],
      },
      settings: {
        onlyCategories: ["performance"],
        throttlingMethod,
        throttling: { cpuSlowdownMultiplier },
      },
    },
    // One assertion reads both passes' reports.
    assert: {
      assertMatrix: [
        // Every row shares its CLS and the font line, and so does each slowed load.
        {
          matchingUrlPattern: ".*",
          assertions: {
            "cumulative-layout-shift": median(0.05),
            "resource-summary:font:count": median(5),
            "resource-summary:font:size": median(84 * KB),
          },
        },
        ...pages.map((page) => ({
          matchingUrlPattern: exactly(lcpUrlOf(page)),
          assertions: { "largest-contentful-paint": median(page.lcp ?? 2000, "warn") },
        })),
        ...pages.map((page) => ({
          matchingUrlPattern: exactly(lcpUrlOf(page)),
          assertions: { "largest-contentful-paint": median(past(page.lcp ?? 2000)) },
        })),
        ...pages.map((page) => ({
          matchingUrlPattern: exactly(urlOf(page)),
          assertions: { "total-blocking-time": best(page.tbt ?? 200, "warn") },
        })),
        ...pages.map((page) => ({
          matchingUrlPattern: exactly(urlOf(page)),
          assertions: {
            "total-blocking-time": best(past(page.tbt ?? 200)),
            "resource-summary:third-party:count": median(thirdPartyRequests(page)),
            "resource-summary:third-party:size": median(0),
            "resource-summary:total:size": median(page.transfer * KB),
          },
        })),
      ],
    },
  },
}
