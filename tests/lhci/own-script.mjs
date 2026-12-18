import { readdirSync, readFileSync } from "node:fs"

import budgets from "./budgets.cjs"

// Each row's JavaScript line, from the old repo's tests/lhci/own-script.mjs: the store's own
// first-load JavaScript, the scripts a page fetched from the storefront's address as served
// (gzip, headers included), on the median of its three runs. A Lighthouse CI assertion weighs
// every script a page loads, another site's too, so this script reads the store's own from the
// reports that run.sh's two passes have just written beside it. It also fails a row whose load
// ended at another address: an account page whose session the backend refused goes to Sign in,
// and would otherwise pass on that page's numbers.
const { STOREFRONT_URL, KB, PAGES, pagesOfPart, urlOf } = budgets
const REPORTS = ".lighthouseci"

const kb = (bytes) => `${(bytes / KB).toFixed(1)} KB`
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

/** The bytes of the scripts one report's page fetched from the storefront. */
function ownScriptBytes({ audits }) {
  return audits["network-requests"].details.items
    .filter((item) => item.resourceType === "Script" && item.url.startsWith(`${STOREFRONT_URL}/`))
    .reduce((sum, item) => sum + item.transferSize, 0)
}

// Each page's readings, by the address Lighthouse CI loaded, and where each
// load ended.
const readings = new Map()
const endings = new Map()
for (const name of readdirSync(REPORTS).filter((file) => /^lhr-[\d-]+\.json$/.test(file))) {
  const report = JSON.parse(readFileSync(`${REPORTS}/${name}`, "utf8"))
  readings.set(report.requestedUrl, [
    ...(readings.get(report.requestedUrl) ?? []),
    ownScriptBytes(report),
  ])
  endings.set(report.requestedUrl, [
    ...(endings.get(report.requestedUrl) ?? []),
    report.finalDisplayedUrl,
  ])
}

let failed = false
for (const page of pagesOfPart(PAGES, process.env.LHCI_PART)) {
  const runs = readings.get(urlOf(page))
  if (!runs) throw new Error(`no report for ${page.path}`)
  const elsewhere = endings.get(urlOf(page)).filter((url) => url !== urlOf(page))
  if (elsewhere.length > 0) {
    failed = true
    console.log(
      `A load of ${page.path} ended at ${elsewhere.join(", ")}: its row weighs another page`
    )
    continue
  }
  const bytes = median(runs)
  const within = bytes <= page.script * KB
  failed ||= !within
  console.log(
    `JavaScript ${kb(bytes)} of the store's own, ${within ? "within" : "OVER"} the ${page.script} KB row: ${page.path}`
  )
}
if (failed) process.exit(1)
