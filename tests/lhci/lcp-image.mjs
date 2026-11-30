import { readdirSync, readFileSync } from "node:fs"

// The LCP image line of the old repo's tests/lhci/lcp-image.mjs: the image that is a page's
// largest paint weighs at most 120 KB as served. Lighthouse 13 no longer names that image's
// request, so this script holds every image a page loads to the line, the LCP image with them
// (ADR 0026). It reads the reports that run.sh's two passes have just written beside it.
const REPORTS = ".lighthouseci"
const BUDGET = 120 * 1024

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`

// The heaviest image of each page, over its three runs.
const heaviest = new Map()
for (const name of readdirSync(REPORTS).filter((file) => /^lhr-[\d-]+\.json$/.test(file))) {
  const report = JSON.parse(readFileSync(`${REPORTS}/${name}`, "utf8"))
  const page = report.finalDisplayedUrl
  for (const request of report.audits["network-requests"].details.items) {
    if (request.resourceType !== "Image") continue
    if (request.transferSize > (heaviest.get(page)?.bytes ?? -1)) {
      heaviest.set(page, { bytes: request.transferSize, url: request.url })
    }
  }
}

for (const [page, { bytes, url }] of heaviest) {
  const verdict = bytes <= BUDGET ? "within" : "OVER"
  console.log(`Heaviest image ${kb(bytes)}, ${verdict} the ${kb(BUDGET)} budget: ${page}`)
  if (bytes > BUDGET) console.log(`  ${url}`)
}
if ([...heaviest.values()].some(({ bytes }) => bytes > BUDGET)) process.exit(1)
