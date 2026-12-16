import { readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { CRAFTS, findIndianState } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { AboutStatements, CraftContent, parseContent } from "./lib/content"

// The content files themselves, read as the pages read them (lib/content.ts), so a file that breaks
// a rule fails here and not on a shopper's page. The old repo's cases for the crafts' files, word
// for word; the last of them is the store's own. Then its cases for Help and About.

const CONTENT = new URL("../content/", import.meta.url)

const read = (name: string) =>
  parseContent(readFileSync(fileURLToPath(new URL(`${name}.md`, CONTENT)), "utf8"), name)

describe("the craft content files", () => {
  it("has one file for each craft in the registry, and no other", () => {
    const files = readdirSync(fileURLToPath(new URL("crafts/", CONTENT))).sort()
    expect(files).toEqual(CRAFTS.map((craft) => `${craft.handle}.md`).sort())
  })

  it.each(CRAFTS.map((craft) => craft.handle))(
    "%s records its hero's credit and licence, a summary and its sources",
    (handle) => {
      const { fields, body } = read(`crafts/${handle}`)
      expect(Object.keys(fields).sort()).toEqual(
        [
          "summary",
          "hero_image",
          "hero_alt",
          "hero_credit",
          "hero_licence",
          "hero_requires_attribution",
          "sources",
          "last_updated",
        ].sort()
      )
      expect(fields.summary).not.toBe("")
      expect(fields.last_updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      // An image needs its alt text; without one there is no credit to give.
      if (fields.hero_image) expect(fields.hero_alt).not.toBe("")
      else
        expect([
          fields.hero_alt,
          fields.hero_credit,
          fields.hero_licence,
          fields.hero_requires_attribution,
        ]).toEqual(["", "", "", ""])
      // The page reads the file through the typed schema, so the file must parse.
      expect(() => CraftContent.parse(fields)).not.toThrow()
      const sources = JSON.parse(fields.sources ?? "") as unknown[]
      expect(sources.length).toBeGreaterThan(0)
      for (const source of sources) {
        expect(source).toEqual({
          title: expect.any(String),
          publisher: expect.any(String),
          url: expect.stringMatching(/^https:\/\//),
          accessed_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        })
      }
      expect(body.trim()).not.toBe("")
    }
  )

  // The summary sits beside the craft's place on its tile and its page, so it says what the craft
  // is, in one sentence, without naming the place.
  it.each(CRAFTS)("$name's summary is one sentence that leaves the place to its tile", (craft) => {
    const { summary = "" } = read(`crafts/${craft.handle}`).fields
    expect(summary).toMatch(/^[^.]+\.$/)
    for (const place of craft.places) {
      const state = findIndianState(place.state_code)?.name
      for (const name of [state, place.district]) {
        if (name) expect(summary).not.toContain(name)
      }
    }
  })

  // The history is sourced by the list under it, so no sentence cites a source in brackets the way
  // "(Impart, Kantha Embroidery)" did. A citation names the publisher or a part of it ("Impart" of
  // "Encyclopedia of Art, Impart"), so an aside may still name a spelling or a place a title holds.
  it.each(CRAFTS)("$name's history cites no source inline", (craft) => {
    const { fields, body } = read(`crafts/${craft.handle}`)
    const publishers = CraftContent.parse(fields).sources.flatMap(
      (source) => source.publisher?.split(", ") ?? []
    )
    for (const [aside = ""] of body.matchAll(/\([^)]*\)/g)) {
      for (const publisher of publishers) {
        expect(aside, `${aside} names ${publisher}`).not.toContain(publisher)
      }
    }
  })

  it.each(CRAFTS)("$name's history holds no HTML and no image, which the page drops", (craft) => {
    expect(read(`crafts/${craft.handle}`).body).not.toMatch(/<[a-z/!]|!\[/i)
  })
})

describe("help.md", () => {
  it("holds the page's words around the record and nothing the page does not show", () => {
    expect(Object.keys(read("help").fields).sort()).toEqual(
      [
        "title",
        "lead",
        "last_updated",
        "whatsapp_line",
        "email_line",
        "phone_line",
        "grievance_line",
      ].sort()
    )
  })
})

describe("about.md", () => {
  it("holds the page's words around the catalogue and nothing the page does not show", () => {
    expect(Object.keys(read("about").fields).sort()).toEqual(
      ["title", "lead", "last_updated", "crafts_line", "sourcing", "photography", "packing"].sort()
    )
  })

  it("carries the three How the stall works statements, each with its title and a confirmed source", () => {
    const statements = AboutStatements.parse(read("about").fields)
    expect(statements.map((statement) => statement.key)).toEqual([
      "sourcing",
      "photography",
      "packing",
    ])
    for (const statement of statements) {
      expect(statement.source).toMatch(/^Confirmed by the owner on /)
      // No statement claims that every piece is made by hand, in
      // either of its wordings.
      const words = `${statement.title} ${statement.statement} ${statement.in_full ?? ""}`
      expect(words).not.toMatch(/hand/i)
    }
  })
})
