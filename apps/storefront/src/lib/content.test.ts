import { readdirSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"

import { BUSINESS } from "@artisankatha/shared"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Markdown } from "@/components/editorial/markdown"

import { plainText } from "./business-settings"
import {
  AboutStatements,
  CraftContent,
  InfoPageContent,
  faqQuestions,
  parseContent,
  readAboutContent,
  readContent,
  readCraftContent,
  readHelpContent,
  readPolicyContent,
} from "./content"

// The content reader: front matter of `key: value` lines between two `---` lines, a list or an
// object written as one line of JSON, then the Markdown body. The old repo's test, with the cases
// of the files the store has. The home's headline is in the plate itself here, so its file and its
// cases stay out. A statement of About's names who confirmed it in one line, and none is a demo's
// (ADR 0125). Privacy comes with slice 78.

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

/** A content file's Markdown as its page draws it. */
const draw = (body: string) => renderToStaticMarkup(createElement(Markdown, { body }))

// Every file the release ships is drawn as its page draws it, so a directive or a setting that
// isn't one fails here, before a page would fail on it.
describe("the content directory", () => {
  const files = readdirSync(path.join(process.cwd(), "content"), {
    recursive: true,
    encoding: "utf8",
  })
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.replace(/\.md$/, ""))

  it.each(files)("renders %s.md with every directive known", async (name) => {
    const { body, fields } = await readContent(name)
    expect(() => draw(body)).not.toThrow()
    // A page's lead may write a setting too.
    expect(() => plainText(fields.lead ?? "")).not.toThrow()
  })

  it("refuses a :setting key the business record does not answer, naming it", () => {
    expect(() => draw('Returns run :setting{key="returns.window_weeks"} weeks.')).toThrow(
      /returns\.window_weeks/
    )
  })

  it("refuses a :setting that names no key, and reads one with spaces round it", () => {
    expect(() => draw("Cash up to :setting{cod.max_order}.")).toThrow(/needs key=/)
    expect(() => draw('Cash up to :setting{ key="cod.max_order" }.')).not.toThrow()
  })

  it("refuses a directive that is not a content directive", () => {
    expect(() => draw("Call :phone{number=1} now.")).toThrow(/:phone/)
    expect(() => draw("::gallery\n")).toThrow(/:gallery/)
  })
})

describe("AboutStatements", () => {
  const SOURCE = "Confirmed by the owner on 15 October 2026"
  const line = (title: string) => JSON.stringify({ title, statement: `${title}.`, source: SOURCE })
  const fields = {
    title: "About ArtisanKatha",
    sourcing: line("Bought from the makers"),
    photography: line("Photographed as it is"),
    packing: line("Wrapped and boxed"),
  }

  it("reads the three statements in order, each with its title and source", () => {
    expect(AboutStatements.parse(fields)).toEqual([
      {
        key: "sourcing",
        title: "Bought from the makers",
        statement: "Bought from the makers.",
        source: SOURCE,
      },
      {
        key: "photography",
        title: "Photographed as it is",
        statement: "Photographed as it is.",
        source: SOURCE,
      },
      {
        key: "packing",
        title: "Wrapped and boxed",
        statement: "Wrapped and boxed.",
        source: SOURCE,
      },
    ])
  })

  it("keeps the fuller wording a statement has for About, under the same source", () => {
    const photography = JSON.stringify({
      title: "Photographed as it is",
      statement: "We take every photograph ourselves.",
      in_full: "We take every photograph ourselves. Nothing is from a stock library.",
      source: SOURCE,
    })
    const [, read] = AboutStatements.parse({ ...fields, photography })
    expect(read).toEqual({
      key: "photography",
      title: "Photographed as it is",
      statement: "We take every photograph ourselves.",
      in_full: "We take every photograph ourselves. Nothing is from a stock library.",
      source: SOURCE,
    })
  })

  it("refuses a statement without a title or a source, or a missing statement", () => {
    const noTitle = JSON.stringify({ statement: "S.", source: SOURCE })
    expect(() => AboutStatements.parse({ ...fields, sourcing: noTitle })).toThrow(/title/)
    const noSource = JSON.stringify({ title: "W", statement: "S." })
    expect(() => AboutStatements.parse({ ...fields, packing: noSource })).toThrow(/source/)
    const missing = {
      title: fields.title,
      sourcing: fields.sourcing,
      photography: fields.photography,
    }
    expect(() => AboutStatements.parse(missing)).toThrow(/packing/)
  })
})

describe("InfoPageContent", () => {
  const fields = { title: "Terms of sale", lead: "The terms.", last_updated: "2026-10-10" }

  it("reads a page's title, lead and the day it last changed", () => {
    expect(InfoPageContent.parse(fields)).toEqual(fields)
  })

  it("refuses a page without a lead, or with a malformed date", () => {
    expect(() => InfoPageContent.parse({ ...fields, lead: "" })).toThrow(/lead/)
    expect(() => InfoPageContent.parse({ ...fields, last_updated: "10/10/2026" })).toThrow(
      /last_updated/
    )
  })
})

describe("plainText", () => {
  it("writes a lead's settings as their values and its links as their words, for a meta description", () => {
    expect(
      plainText(
        'Returns within :setting{key="returns.window_days"} days, as [Delivery and returns](/policies/delivery-and-returns) says.'
      )
    ).toBe("Returns within 7 days, as Delivery and returns says.")
  })

  it("refuses a key the business record does not answer", () => {
    expect(() => plainText(':setting{key="returns.window_weeks"}')).toThrow(/window_weeks/)
  })

  // A phrase key is written to sit inside a sentence, so a policy says each
  // fact in one sentence with the record's words.
  it("writes the phrase keys as words inside a sentence", () => {
    expect(
      plainText(
        'We send parcels :setting{key="dispatch.days"}, except on holidays, and :setting{key="dispatch.same_day"}.'
      )
    ).toBe(
      "We send parcels Monday to Saturday, except on holidays, and nothing leaves on the day you order."
    )
    expect(plainText('We refund :setting{key="returns.legal_floor_refund"}.')).toBe(
      "We refund the full price along with the delivery fee you paid."
    )
    expect(
      plainText(
        'We write back within :setting{key="grievance.acknowledge"}, and again within :setting{key="grievance.resolve"}.'
      )
    ).toBe("We write back within 48 hours, and again within one month.")
  })
})

describe("faqQuestions", () => {
  it("reads each ## heading as a question and what follows as its answer, anchored by its words", () => {
    expect(
      faqQuestions(
        "## Where's my order?\n\nOpen the link.\n\nOr write.\n\n## Can I cancel?\n\nYes.\n"
      )
    ).toEqual([
      {
        anchor: "wheres-my-order",
        question: "Where's my order?",
        answer: "Open the link.\n\nOr write.",
      },
      { anchor: "can-i-cancel", question: "Can I cancel?", answer: "Yes." },
    ])
  })

  it("refuses words before the first question, and a question with no answer", () => {
    expect(() => faqQuestions("Hello.\n\n## Can I cancel?\n\nYes.\n")).toThrow(/before/)
    expect(() => faqQuestions("## Can I cancel?\n\n## Can I return?\n\nYes.\n")).toThrow(
      /Can I cancel\?/
    )
  })
})

describe("the information pages' files", () => {
  it("reads Help with one set of questions, Where's my order? first and open to its anchor", async () => {
    const help = await readHelpContent()
    expect(help.title).toBe("Help and contact")
    expect(help.questions.map(({ question }) => question)).toEqual([
      "Where's my order?",
      "When will my order reach me?",
      "What does delivery cost?",
      "Can I pay cash on delivery?",
      "How do I return a piece?",
      "Can I cancel my order?",
      "Do you deliver outside India?",
    ])
    expect(help.questions[0]?.anchor).toBe("wheres-my-order")
  })

  it.each([
    ["delivery-and-returns", "Delivery and returns"],
    ["cash-on-delivery", "Cash on delivery"],
    ["terms", "Terms of sale"],
    ["grievance", "Grievance redressal"],
  ] as const)("reads the %s policy as %s, with its lead and its day", async (kind, title) => {
    const policy = await readPolicyContent(kind)
    expect(policy.title).toBe(title)
    expect(policy.lead).not.toBe("")
    expect(policy.last_updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it("reads the delivery and returns policy with a section for each part, each with its anchor", async () => {
    const { body } = await readPolicyContent("delivery-and-returns")
    expect(body.match(/^## .+$/gm)).toEqual([
      "## Delivery",
      "## When your parcel leaves",
      "## Cancelling an order",
      "## Returns",
      "## Refunds",
    ])
  })

  // The cash-on-delivery policy, Help's answer and the policy menu state
  // that the stall offers it, as the record does today; only the fee panel
  // follows the switch by itself. Turning it off is a reviewed change to
  // business.ts, and this fails it until those words are rewritten.
  it("offers cash on delivery in its words only while the record does", () => {
    expect(BUSINESS.cod.enabled).toBe(true)
  })

  it("states the 18+ rule in the terms", async () => {
    expect((await readPolicyContent("terms")).body).toMatch(/18 or over/)
  })

  it("reads About, whose owner's words say who runs the stall", async () => {
    const about = await readAboutContent()
    expect(about.title).toBe("About the stall")
    expect(plainText(about.owner ?? "")).toMatch(/^ArtisanKatha is a project of Nanritam\./)
  })

  // The store's own, for the old store's Issues 416 and 417.
  it("says by when a damaged, wrong or late piece is reported, and when a parcel is late", async () => {
    const { body } = await readPolicyContent("delivery-and-returns")
    expect(plainText(body)).toContain(
      "If a piece arrives damaged, wrong, not as described or late, write to us within 7 days of delivery with your order number and a photo of it."
    )
    expect(body).toContain(
      "A parcel is late when it reaches you after the latest delivery date checkout showed for your order."
    )
  })

  it("holds the terms' clauses on a wrong price, on events outside our control and on the courts", async () => {
    const terms = plainText((await readPolicyContent("terms")).body)
    expect(terms).toContain("If a piece is listed at a price that is plainly a mistake")
    expect(terms).toContain("If a flood, a strike or a courier's shutdown delays your parcel")
    expect(terms).toContain("the courts at Kolkata have jurisdiction")
    expect(terms).toContain(
      "This doesn't affect your right to complain to the consumer commission where you live."
    )
  })

  // The owner's words of 15 December 2026.
  it("names the seller as SPECTRA, under Nanritam, and never by its kind of body", async () => {
    const kinds = ["delivery-and-returns", "cash-on-delivery", "terms", "grievance"] as const
    const policies = await Promise.all(kinds.map((kind) => readPolicyContent(kind)))
    const words = plainText(
      [(await readContent("about")).body, ...policies.map(({ body }) => body)].join("\n")
    )
    expect(words).toContain(
      "SPECTRA, under Nanritam, sells you the pieces and writes your invoice."
    )
    expect(words).not.toMatch(/partnership|\bfirm\b/i)
  })
})
