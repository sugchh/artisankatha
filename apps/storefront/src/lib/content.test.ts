import { readFile } from "node:fs/promises"

import { afterEach, describe, expect, it, vi } from "vitest"

import { CraftContent, parseContent, readCraftContent } from "./content"

// The content reader: front matter of `key: value` lines between two `---` lines, a list or an
// object written as one line of JSON, then the Markdown body. The old repo's test, with the cases
// of the files the store has: one for each craft. The home's headline, About's statements, Help and
// the policies, and the business values their words write as `:setting`, bring their cases with
// their files (slice 46).

// The cache directives are Next's; here the reader runs as a plain function.
vi.mock("next/cache", () => ({ cacheLife: () => {} }))
// The files are read for real. The stand-in only says which were asked for.
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>()
  return { ...real, readFile: vi.fn(real.readFile) }
})

afterEach(() => {
  vi.mocked(readFile).mockClear()
})

describe("parseContent", () => {
  it("reads the front matter as strings and keeps the body after it", () => {
    const file = parseContent(
      '---\ntitle: About\nhero_image:\nsources: [{"label": "x"}]\n---\n\nBody text.\n',
      "about"
    )
    expect(file.fields).toEqual({ title: "About", hero_image: "", sources: '[{"label": "x"}]' })
    expect(file.body).toBe("\nBody text.\n")
  })

  it("refuses a file without front matter, naming the file", () => {
    expect(() => parseContent("Body only\n", "home")).toThrow(/home\.md has no front matter/)
  })

  it("refuses a line that is not key: value, naming the file and the line", () => {
    expect(() => parseContent("---\nTitle = x\n---\n", "home")).toThrow(
      /home\.md: not a key: value line: Title = x/
    )
  })
})

describe("readCraftContent", () => {
  it("reads a craft's file by handle, whose hero is blank until the owner supplies one", async () => {
    const kantha = await readCraftContent("kantha")
    expect(kantha?.hero).toBeNull()
    expect(kantha?.summary).toMatch(/^Embroidery in simple running stitches/)
    expect(kantha?.sources[0]?.url).toMatch(/^https:\/\//)
    expect(kantha?.body).toMatch(/echo quilting/)
  })

  it("reads a craft with no content file as none, so the page answers not found", async () => {
    vi.mocked(readFile).mockRejectedValueOnce(Object.assign(new Error("none"), { code: "ENOENT" }))
    expect(await readCraftContent("kantha")).toBeNull()
  })

  it("asks the disk for a craft of the registry alone, whoever hands over the handle", async () => {
    for (const handle of ["../../README", "no-such-craft", "Kantha", ""]) {
      expect(await readCraftContent(handle)).toBeNull()
    }
    expect(readFile).not.toHaveBeenCalled()
    expect(await readCraftContent("kantha")).not.toBeNull()
    expect(readFile).toHaveBeenCalledOnce()
  })
})

describe("CraftContent", () => {
  const hero = "https://media.example/kantha.webp"
  const source = {
    title: "Nakshi Kantha",
    publisher: "One District One Product",
    url: "https://example.org/odop",
    accessed_on: "2026-09-28",
  }
  const parse = (over: Partial<Record<string, string>> = {}) =>
    CraftContent.parse({
      summary: "Kantha is embroidery in running stitches.",
      hero_image: "",
      hero_alt: "",
      hero_credit: "",
      hero_licence: "",
      hero_requires_attribution: "",
      sources: JSON.stringify([source]),
      last_updated: "2026-09-28",
      ...over,
    })

  it("reads a blank hero as none and types the summary, the sources and the date", () => {
    expect(parse()).toEqual({
      hero: null,
      summary: "Kantha is embroidery in running stitches.",
      sources: [source],
      last_updated: "2026-09-28",
    })
  })

  it("keeps a supplied hero with its alt text, its credit and whether its licence requires attribution", () => {
    expect(
      parse({
        hero_image: hero,
        hero_alt: "Stitching",
        hero_credit: "Photo: Rina Das",
        hero_licence: "CC BY-SA 4.0",
        hero_requires_attribution: "true",
      }).hero
    ).toEqual({
      url: hero,
      alt: "Stitching",
      credit: "Photo: Rina Das",
      requires_attribution: true,
    })
    expect(
      parse({ hero_image: hero, hero_alt: "Stitching", hero_credit: "Photo: Rina Das" }).hero
    ).toEqual({
      url: hero,
      alt: "Stitching",
      credit: "Photo: Rina Das",
      requires_attribution: false,
    })
    expect(parse({ hero_image: hero, hero_alt: "Stitching" }).hero).toEqual({
      url: hero,
      alt: "Stitching",
      credit: null,
      requires_attribution: false,
    })
  })

  it("refuses a hero without alt text, and a licence that requires attribution without a credit", () => {
    expect(() => parse({ hero_image: hero })).toThrow(/hero_alt/)
    expect(() =>
      parse({ hero_image: hero, hero_alt: "Stitching", hero_requires_attribution: "true" })
    ).toThrow(/hero_credit/)
  })

  it("refuses a hero that isn't a page's https address, as it refuses such a source", () => {
    for (const url of [
      "javascript:alert(1)",
      "data:image/png;base64,AA",
      "http://media.example/a",
    ]) {
      expect(() => parse({ hero_image: url, hero_alt: "Stitching" }), url).toThrow(/hero_image/)
    }
  })

  it("keeps a source that has no publisher, no page or no recorded date (04 C.4), and needs at least one source", () => {
    expect(parse({ sources: JSON.stringify([{ title: "A book" }]) }).sources).toEqual([
      { title: "A book" },
    ])
    expect(() => parse({ sources: "[]" })).toThrow(/sources/)
  })

  it("refuses a summary that is not there, a source without a title, a source still written as one label, a URL off HTTPS, and a malformed date", () => {
    expect(() => parse({ summary: "" })).toThrow(/summary/)
    expect(() => parse({ sources: JSON.stringify([{ url: source.url }]) })).toThrow(/sources/)
    expect(() =>
      parse({ sources: JSON.stringify([{ label: "Nakshi Kantha, ODOP", url: source.url }]) })
    ).toThrow(/sources/)
    expect(() => parse({ sources: JSON.stringify([{ ...source, url: "http://x" }]) })).toThrow(
      /sources/
    )
    expect(() => parse({ sources: "not json" })).toThrow(/sources/)
    expect(() => parse({ last_updated: "28-09-2026" })).toThrow(/last_updated/)
  })
})
