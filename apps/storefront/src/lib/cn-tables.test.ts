import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { build } from "cn/build"
import { afterAll, describe, expect, it } from "vitest"

// cn-tables.ts is the merge tables compiled from theme.css (utils.ts,
// ADR-112). They are committed, so this test compiles them again and holds
// the file to the result: a token added to theme.css, or a new version of
// the compiler, fails here until `npm run cn:tables` has rewritten the file.
const STOREFRONT = fileURLToPath(new URL("../..", import.meta.url))
const COMMITTED = "src/lib/cn-tables.ts"

describe("the committed merge tables", () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "cn-tables-"))
  afterAll(() => rmSync(scratch, { recursive: true, force: true }))

  it("are what `npm run cn:tables` writes from theme.css", async () => {
    // The same options as the cn:tables script, written beside nothing: the
    // file keeps its name, which the generator quotes in its header.
    const { source, warnings } = await build({
      cwd: STOREFRONT,
      full: true,
      css: "src/app/theme.css",
      out: path.join(scratch, path.basename(COMMITTED)),
    })
    expect(warnings).toEqual([])
    expect(readFileSync(path.join(STOREFRONT, COMMITTED), "utf8")).toBe(source)
  })
})
