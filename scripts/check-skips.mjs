// Stops a test that is skipped without its slice's number, and a test marked "only".
// docs/adr/0011 says why. Run it with: node scripts/check-skips.mjs
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const MARK = /\b(?:it|test|describe)\.(skip|only)\b/g
const NAMED = /^\(\s*["'`]slice \d+: /
// Inside a browser test, Playwright's skip by the run's width: `test.skip(isMobile, "why")` or
// `test.skip(!isMobile, "why")`. The case runs at the other width, so nothing waits (ADR 0043).
const BY_WIDTH = /^\(\s*!?isMobile\s*,\s*["'`]/

/** What a test file leaves out: the lines that break the rule, and how many cases wait for a slice. */
export function readSkips(text) {
  const bad = []
  let waiting = 0
  for (const found of text.matchAll(MARK)) {
    const line = text.slice(0, found.index).split("\n").length
    const rest = text.slice(found.index + found[0].length)
    if (found[1] === "only") bad.push(`${line}: "only" stops every other test in the file`)
    else if (NAMED.test(rest)) waiting += 1
    else if (found[0] === "test.skip" && BY_WIDTH.test(rest)) continue
    else bad.push(`${line}: a skipped test must be named "slice NN: …"`)
  }
  return { bad, waiting }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const listed = execFileSync("git", ["ls-files", "apps", "packages", "tests"], {
    encoding: "utf8",
  })
  const files = listed.split("\n").filter((file) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(file))
  let waiting = 0
  for (const file of files) {
    const skips = readSkips(readFileSync(file, "utf8"))
    waiting += skips.waiting
    for (const line of skips.bad) console.error(`${file}:${line}`)
    if (skips.bad.length > 0) process.exitCode = 1
  }
  console.log(`check-skips: ${files.length} test files, ${waiting} cases wait for a slice`)
}
