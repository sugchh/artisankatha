import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Every load's numbers, printed before the assertion, which names only a row past its line. Issue
// 278's item 2 reads them: whether the loads with Chrome slowed alone can judge a photograph's row.
const REPORTS = ".lighthouseci"
const ADDRESS_WIDTH = 40

// A load that Lighthouse couldn't finish has no number: it prints NaN, and the assertion says why.
const numeric = (id) => (report) => report.audits[id]?.numericValue ?? NaN
const sentKb = (report) =>
  report.audits["resource-summary"]?.details?.items.find((item) => item.resourceType === "total")
    ?.transferSize / 1024

/**
 * One line for each address Lighthouse CI loaded, in the order the loads ran: LCP and TBT in ms,
 * CLS, and the KB sent. A page's load with Chrome slowed has its #slowed address, so its own line.
 */
export function loadLines(reports) {
  const loads = Map.groupBy(reports, (report) => report.requestedUrl)
  return [...loads].map(([url, runs]) => {
    const { pathname, search, hash } = new URL(url)
    const each = (read, show = Math.round) => runs.map((run) => show(read(run))).join(" ")
    return [
      `${pathname}${search}${hash}`.padEnd(ADDRESS_WIDTH),
      `LCP ${each(numeric("largest-contentful-paint"))}`,
      `TBT ${each(numeric("total-blocking-time"))}`,
      `CLS ${each(numeric("cumulative-layout-shift"), (cls) => cls.toFixed(2))}`,
      `KB ${each(sentKb)}`,
    ].join("  ")
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // The reports are named by the time each load ended, so their names sort in load order.
  const reports = readdirSync(REPORTS)
    .filter((file) => /^lhr-[\d-]+\.json$/.test(file))
    .sort()
    .map((file) => JSON.parse(readFileSync(`${REPORTS}/${file}`, "utf8")))
  console.log("Each load: LCP and TBT in ms, CLS, and KB as sent. A page with a #slowed line takes")
  console.log("its LCP from that line, and every other number from its first (ADR 0044).")
  for (const line of loadLines(reports)) console.log(line)
}
