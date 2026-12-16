import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

// What a page's first load brings to the browser. The old repo's test (its ADR-112 and ADR-114),
// brought in lesson 56. It reads this app's static imports, so it names the import that breaks a
// rule in the pull request that adds it, where the speed budget only shows a larger number.
//
// The first rule: an island holds neither the class-merging engine (`cn` in lib/utils.ts) nor
// Base UI. An island joins finished class strings, and a sheet or a menu is fetched on demand
// through a dynamic import (ADR 0040, ADR 0059).
const SRC = fileURLToPath(new URL(".", import.meta.url))

// The Base UI parts are client modules by the kit's convention, and are reached only through an
// island's dynamic import: the Dialog through the gallery's lightbox since lesson 65 (ADR 0069).
const ON_DEMAND = new Set([
  "components/ui/dialog.tsx",
  "components/ui/dropdown-menu.tsx",
  "components/ui/sheet.tsx",
])
const MERGE_ENGINE = "lib/utils.ts"

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .map((file) => file.split(path.sep).join("/"))

const read = (file: string) => readFileSync(path.join(SRC, file), "utf8")
const directive = (file: string) => read(file).match(/^["']use (client|server)["']/)?.[1]

/** The modules a file imports for their values: static imports only, type imports left out. */
function importsOf(file: string): string[] {
  return [...read(file).matchAll(/^import (?!type\b)[^"']*["']([^"']+)["']/gm)].flatMap((match) =>
    match[1] ? [match[1]] : []
  )
}

/** A specifier inside this app as its path under src, or undefined for a package. */
function resolve(from: string, specifier: string): string | undefined {
  if (!specifier.startsWith("@/") && !specifier.startsWith(".")) return undefined
  const base = specifier.startsWith("@/")
    ? specifier.slice(2)
    : path.posix.join(path.posix.dirname(from), specifier)
  return [base, `${base}.ts`, `${base}.tsx`].find(
    (candidate) => /\.tsx?$/.test(candidate) && existsSync(path.join(SRC, candidate))
  )
}

/** Every import an island reaches without a dynamic import, as "importer -> imported". */
function reached(island: string): string[] {
  const seen = new Set([island])
  const edges: string[] = []
  const queue = [island]
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const specifier of importsOf(file)) {
      const target = resolve(file, specifier)
      edges.push(`${file} -> ${target ?? specifier}`)
      // A server action's module stays on the server: the island holds a reference.
      if (target === undefined || seen.has(target) || directive(target) === "server") continue
      seen.add(target)
      queue.push(target)
    }
  }
  return edges
}

describe("the client islands of a page's first load", () => {
  const islands = sources.filter((file) => directive(file) === "client" && !ON_DEMAND.has(file))

  it("find each part that is fetched on demand, the Dialog included", () => {
    expect(sources).toEqual(expect.arrayContaining([...ON_DEMAND]))
  })

  it("are found", () => {
    expect(islands).toContain("components/layout/mobile-nav.tsx")
    expect(islands).toContain("components/commerce/bag-line-forms.tsx")
    expect(islands).toContain("components/listing/sort-control.tsx")
    expect(islands).toContain("components/listing/filter-control.tsx")
    expect(islands).toContain("components/listing/all-types-control.tsx")
    expect(islands).toContain("components/listing/facet-panel-live.tsx")
    expect(islands).toContain("components/piece/gallery-track.tsx")
    expect(islands).toContain("components/piece/photo-alone.tsx")
    expect(islands).toContain("components/piece/option-pending.tsx")
  })

  it.skip("slice 70: the Blog's share list is found", () => {
    expect(islands).toContain("components/blog/share-list.tsx")
  })

  it.each(islands)("%s reaches neither the merge engine nor Base UI", (island) => {
    const breaches = reached(island).filter((edge) => {
      const imported = edge.split(" -> ")[1] ?? ""
      return (
        imported === MERGE_ENGINE ||
        ON_DEMAND.has(imported) ||
        imported === "cn" ||
        imported.startsWith("cn/") ||
        imported.startsWith("@base-ui/")
      )
    })
    expect(breaches).toEqual([])
  })
})

// The second rule: a first load brings only its own route's chunks. What a server component hands
// the browser is a client reference: a module marked "use client", or one of the packages below
// (every lucide icon renders the package's one client module). The bundler makes one group of
// chunks for each server entry of a route: the root layout, the not-found page and the page. What
// the layout's group holds, every page has. The others are siblings, and each carries what it
// needs beyond the layout. So a client reference that two pages hold, and the layout doesn't, is
// written into each page's own chunk.
//
// next/image was such a reference: the home and a piece's page held it alone, and the shop held it
// beside Sort's island, so the shop's chunk carried a second copy (Issue 139). The old store kept
// next/image and made every page hold it (its ADR-114). Here no module imports it at all:
// components/piece/photograph.tsx asks next/image's getImageProps for a photograph's attributes on
// the server and writes a plain img, so the browser is handed no script for a photograph
// (ADR 0060).
const CLIENT_PACKAGES = new Set(["lucide-react", "next/form", "next/link"])

/** Whether a file imports or re-exports any of next/image but getImageProps, a server function. */
const importsImageComponent = (file: string) =>
  /^(?:import|export) (?!type\b)(?!\{ getImageProps \} from)[^"']*["']next\/image["']/m.test(
    read(file)
  )

/** The client references a server entry reaches by static imports; the walk stops at a client module. */
function clientReferences(entry: string): Set<string> {
  const references = new Set<string>()
  const seen = new Set([entry])
  const queue = [entry]
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const specifier of importsOf(file)) {
      const target = resolve(file, specifier)
      if (target === undefined) {
        if (CLIENT_PACKAGES.has(specifier)) references.add(specifier)
      } else if (directive(target) === "client") references.add(target)
      else if (!seen.has(target) && directive(target) !== "server") {
        seen.add(target)
        queue.push(target)
      }
    }
  }
  return references
}

describe("a photograph", () => {
  it("is drawn by Photograph: no module imports next/image's component", () => {
    // A module named here hands the browser next/image's script. Draw its photograph with
    // Photograph (components/piece/photograph.tsx) instead.
    expect(sources.filter(importsImageComponent)).toEqual([])
  })
})

// Every page's answer carries the not-found page's element, so the layout can show it without a
// request. A reference of the not-found page that a page does not hold is listed with the
// not-found page's chunks, and the page then fetches them. What the layout holds, every page
// holds: the header draws lucide's menu icon, so the not-found page's arrow costs no page a chunk
// (lucide's one client module is the layout's). The app has one not-found page, the root one.
const PIECE_PAGE = "app/products/[handle]/page.tsx"

describe("the client references of the not-found page", () => {
  const notFound = [...clientReferences("app/not-found.tsx")]
  const pages = sources.filter((file) => /^app\/(.+\/)?page\.tsx$/.test(file))
  const layout = clientReferences("app/layout.tsx")
  const holdsThem = (page: string) => {
    const held = new Set([...layout, ...clientReferences(page)])
    expect(notFound.filter((reference) => !held.has(reference))).toEqual([])
  }

  it("are found, with every page", () => {
    expect(notFound).toContain("next/link")
    expect(pages).toContain(PIECE_PAGE)
  })

  // The piece's page holds them through its trail, since lesson 63.
  it.each(pages)("%s holds each of them itself", holdsThem)
})

// The third rule: the business record stays on the server (ADR 0125). It is one object, so a
// browser module that reads anything from its file carries all of it, the grievance officer's
// name, email and phone with it. A sentence an island shows comes from a module of its own, as the
// hours do (packages/shared/src/support.ts).
const SELLER = "lib/seller.ts"
const RECORD = readFileSync(path.join(SRC, "../../../packages/shared/src/business.ts"), "utf8")
const RECORD_NAMES = new Set(
  [...RECORD.matchAll(/^export (?:function|const) (\w+)/gm)].map((match) => match[1])
)
const importsBusiness = (file: string) =>
  [...read(file).matchAll(/^import (?!type\b)\{([^}]*)\} from ["']@artisankatha\/shared["']/gm)]
    .flatMap((match) => (match[1] ?? "").split(","))
    .some((name) => RECORD_NAMES.has(name.trim().split(/\s/)[0] ?? ""))

describe("the business record", () => {
  const islands = sources.filter((file) => directive(file) === "client")

  it("is found where a server module reads it, by each name its file exports", () => {
    expect(RECORD_NAMES).toContain("BUSINESS")
    expect(RECORD_NAMES).toContain("whatsAppHref")
    expect(importsBusiness(SELLER)).toBe(true)
    expect(islands).toContain("app/error.tsx")
  })

  it.each(islands)("%s leaves it on the server", (island) => {
    const files = [island, ...reached(island).map((edge) => edge.split(" -> ")[1] ?? "")]
    expect(
      files.filter(
        (file) =>
          file === SELLER ||
          ((file.endsWith(".ts") || file.endsWith(".tsx")) && importsBusiness(file))
      )
    ).toEqual([])
  })
})
