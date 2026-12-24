import { describe, expect, it } from "vitest"

import { ABOUT_RELEASE_WORDS } from "../pages/about"
import { AboutV1 } from "./about"

// What the About editor may save (ADR 0175): every word of the page within its limit, and exactly
// six photographs. The names and the limits are the spec's own table, written out here.
const LIMITS = {
  greeting: ["Greeting", 24],
  title: ["Title", 40],
  lead: ["Lead", 200],
  first_button: ["First button", 24],
  owner_heading: ["First section's heading", 40],
  owner_text: ["First section's text", 800],
  works_heading: ["Second section's heading", 40],
  first_statement_title: ["First statement's title", 40],
  first_statement_text: ["First statement's text", 260],
  second_statement_title: ["Second statement's title", 40],
  second_statement_text: ["Second statement's text", 260],
  third_statement_title: ["Third statement's title", 40],
  third_statement_text: ["Third statement's text", 260],
  close_heading: ["Last section's heading", 40],
  close_line: ["Closing line", 120],
  last_button: ["Last button", 24],
} as const

const photograph = (n: number) => ({
  url: `https://media.artisankatha.test/saree-${n}.webp`,
  alt: `Saree ${n}`,
})
const SIX = [1, 2, 3, 4, 5, 6].map(photograph)

/** What a save of the release's words with these changes is refused for, or none. */
const refusals = (words: Record<string, unknown>, photographs: unknown = SIX) => {
  const { error } = AboutV1.safeParse({ words: { ...ABOUT_RELEASE_WORDS, ...words }, photographs })
  return error?.issues.map((issue) => issue.message) ?? []
}
/** The same for six photographs whose third is this one. */
const refusalsOfThird = (third: object) =>
  refusals(
    {},
    SIX.map((each, at) => (at === 2 ? { ...each, ...third } : each))
  )

describe("AboutV1", () => {
  it("takes every word of the page and six photographs in their order, trimmed", () => {
    const words = Object.fromEntries(Object.keys(LIMITS).map((place) => [place, `  ${place}\n`]))
    const spaced = SIX.map(({ url, alt }) => ({ url: ` ${url} `, alt: ` ${alt} ` }))

    expect(AboutV1.parse({ words, photographs: spaced })).toEqual({
      words: Object.fromEntries(Object.keys(LIMITS).map((place) => [place, place])),
      photographs: SIX,
    })
  })

  it.each(Object.entries(LIMITS))("holds %s to its limit, and names it", (place, [name, limit]) => {
    expect(refusals({ [place]: "a".repeat(limit) })).toEqual([])
    expect(refusals({ [place]: ` ${"a".repeat(limit)} ` })).toEqual([])
    expect(refusals({ [place]: "a".repeat(limit + 1) })).toEqual([
      `${name} has ${limit + 1} letters, and takes ${limit} at most.`,
    ])
  })

  it.each(Object.entries(LIMITS))(
    "refuses %s empty or with a NUL, and names it",
    (place, [name]) => {
      expect(refusals({ [place]: "" })).toEqual([`${name} is empty.`])
      expect(refusals({ [place]: " \n " })).toEqual([`${name} is empty.`])
      expect(refusals({ [place]: "Namas\0kar" })).toEqual([
        `${name} holds a character the store can't keep.`,
      ])
    }
  )

  // Each is one character that draws nothing and that trim() leaves, as a page or a chat gives it with
  // the words that are copied from it.
  it.each([
    ["a zero-width space", "\u200b"],
    ["a joiner", "\u200d"],
    ["a word joiner", "\u2060"],
    ["a soft hyphen", "\u00ad"],
    ["a mark for the direction of a text", "\u200e"],
    ["Hangul's filler", "\u3164"],
    ["a blank of Braille", "\u2800"],
    ["a control character", "\u0007"],
  ])("refuses a place or an alt text that holds only %s, as an empty one", (_, unseen) => {
    for (const words of [unseen, ` ${unseen} ${unseen}`]) {
      expect(refusals({ title: words })).toEqual(["Title is empty."])
      expect(refusals({ owner_text: `${words}\n\n${words}` })).toEqual([
        "First section's text is empty.",
      ])
      expect(refusalsOfThird({ alt: words })).toEqual(["Photograph 3's alt text is empty."])
    }
    expect(refusals({ title: `Our${unseen} stall` })).toEqual([])
  })

  it("takes a place that holds one emoji and no letter", () => {
    expect(refusals({ greeting: "\u{1f64f}\u{1f3fd}", title: "\u2764\ufe0f" })).toEqual([])
  })

  it("refuses a page with a place missing, at that place", () => {
    const { greeting: _, ...rest } = ABOUT_RELEASE_WORDS
    const { error } = AboutV1.safeParse({ words: rest, photographs: SIX })
    expect(error?.issues.map((issue) => issue.path)).toEqual([["words", "greeting"]])
  })

  it("keeps the paragraphs of a text", () => {
    const owner_text = "We sell crafts.\n\nSPECTRA writes your invoice."
    const { words } = AboutV1.parse({
      words: { ...ABOUT_RELEASE_WORDS, owner_text },
      photographs: SIX,
    })
    expect(words.owner_text).toBe(owner_text)
  })

  it("refuses a line break in a place that has no paragraphs, and names it", () => {
    const oneLine = Object.entries(LIMITS).filter(([place]) => place !== "owner_text")
    expect(oneLine).toHaveLength(15)
    for (const [place, [name]] of oneLine) {
      for (const lineBreak of ["\n", "\r\n", "\n\n"]) {
        expect(refusals({ [place]: `One${lineBreak}two` })).toEqual([
          `${name} takes no line break.`,
        ])
      }
    }
  })

  it("takes six photographs, no fewer and no more", () => {
    for (const photographs of [[], SIX.slice(1), [...SIX, photograph(7)]]) {
      expect(refusals({}, photographs)).toEqual([
        `About shows 6 photographs, and this has ${photographs.length}.`,
      ])
    }
  })

  it("refuses a photograph with no alt text, or one the store can't keep, and says which", () => {
    expect(refusalsOfThird({ alt: "a".repeat(300) })).toEqual([])
    expect(refusalsOfThird({ alt: "" })).toEqual(["Photograph 3's alt text is empty."])
    expect(refusalsOfThird({ alt: "  " })).toEqual(["Photograph 3's alt text is empty."])
    expect(refusalsOfThird({ alt: "a\0b" })).toEqual([
      "Photograph 3's alt text holds a character the store can't keep.",
    ])
    expect(refusalsOfThird({ alt: "a".repeat(301) })).toEqual([
      "Photograph 3's alt text has 301 letters, and takes 300 at most.",
    ])
  })

  it("refuses a photograph whose address is no web address, and says which", () => {
    const odd = [
      "",
      "saree.webp",
      "javascript:alert(1)",
      "https://media.artisankatha.test/a\0b.webp",
    ]
    for (const url of odd) {
      expect(refusalsOfThird({ url })).toEqual(["Photograph 3 has no web address."])
    }
  })
})
