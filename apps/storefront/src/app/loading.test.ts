import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

// Every page shows the loader while it waits (ADR 0159). Next.js draws a folder's loading.tsx when a
// shopper moves between the folder's own ways on, and not when they move deeper inside one of them.
// So one loading.tsx at the top would leave a move from Your orders to Addresses with no loader,
// and each folder with more than one way on needs its own.
const APP = fileURLToPath(new URL("./", import.meta.url))

const childFolders = (folder: string) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

const holdsPage = (folder: string): boolean =>
  existsSync(join(folder, "page.tsx")) ||
  childFolders(folder).some((child) => holdsPage(join(folder, child)))

/** The pages and folders a shopper can move between here. A [handle] is as many as it has names. */
function waysOn(folder: string): number {
  const children = childFolders(folder).filter((child) => holdsPage(join(folder, child)))
  const own = existsSync(join(folder, "page.tsx")) ? 1 : 0
  return own + children.reduce((ways, child) => ways + (child.startsWith("[") ? 2 : 1), 0)
}

/** Every folder with a page in it or under it, as a path from app/: "" is app/ itself. */
const foldersFrom = (path: string): string[] => [
  path,
  ...childFolders(join(APP, path))
    .map((child) => join(path, child))
    .filter((child) => holdsPage(join(APP, child)))
    .flatMap(foldersFrom),
]
const FOLDERS = foldersFrom("")

const sourceOf = (path: string) => readFileSync(join(APP, path), "utf8")

describe("the loader on every page", () => {
  it.each(FOLDERS.filter((path) => waysOn(join(APP, path)) > 1).map((path) => [path || "app/"]))(
    "%s has a loading.tsx that draws it",
    (named) => {
      const file = join(named === "app/" ? "" : named, "loading.tsx")
      expect(existsSync(join(APP, file)), file).toBe(true)
      expect(sourceOf(file)).toContain("@/components/feedback/page-loader")
    }
  )

  it("the checkout has its own, which keeps the reduced header", () => {
    expect(sourceOf("checkout/loading.tsx")).toContain("<PageLoader checkout />")
  })

  it("no page asks to show nothing while it waits", () => {
    const pages = FOLDERS.map((path) => join(path, "page.tsx")).filter((file) =>
      existsSync(join(APP, file))
    )
    expect(pages.length).toBeGreaterThan(20)
    for (const file of pages) expect(sourceOf(file), file).not.toMatch(/export const instant/)
  })
})
