// Stops a pull request while npm audit finds an advisory of high or critical severity that no
// entry in audit-exceptions.json covers. docs/adr/0014 says why. Run: node scripts/check-audit.mjs
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const STOPS = new Set(["high", "critical"])

/** One line for each advisory that stops the check, or for an audit that couldn't run. */
export function judge(report, exceptions, today) {
  if (report.error) return [`npm audit couldn't run: ${report.message}`]
  const lines = []
  for (const { via } of Object.values(report.vulnerabilities)) {
    for (const found of via) {
      if (!STOPS.has(found.severity)) continue
      const id = found.url.split("/").pop()
      const exception = exceptions.find((each) => each.advisory === id)
      if (exception && today <= exception.ends) continue
      const why = exception ? `its exception ended on ${exception.ends}` : found.title
      lines.push(`${id} (${found.severity}, ${found.name}): ${why}`)
    }
  }
  return lines
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const audit = spawnSync("npm", ["audit", "--json", "--package-lock-only"], { encoding: "utf8" })
  const report = JSON.parse(audit.stdout)
  const exceptions = JSON.parse(readFileSync("audit-exceptions.json", "utf8"))
  const lines = judge(report, exceptions, new Date().toISOString().slice(0, 10))
  for (const line of lines) console.error(line)
  const total = report.metadata?.vulnerabilities?.total ?? 0
  console.log(`check-audit: ${total} findings, ${lines.length} stop the check`)
  if (lines.length > 0) process.exitCode = 1
}
