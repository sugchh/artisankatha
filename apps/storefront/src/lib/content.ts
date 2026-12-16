import { readFile } from "node:fs/promises"
import path from "node:path"

import { craftByHandle, slugify, type Craft } from "@artisankatha/shared"
import { cacheLife } from "next/cache"
import { z } from "zod"

// The content files: content/crafts/*.md, one for each craft, and the information pages', about.md,
// help.md and content/policies/*.md. Each is a block of `key: value` lines between two `---` lines
// and the Markdown body after it. A list or an object is written as one line of JSON, and a blank
// value means none. The files ship with a release and are changed in a pull request, so the readers
// below keep each for hours under no tag: a release starts with an empty cache, and `next dev`
// shows an edit after a restart. The business values their words name are in business-settings.ts.

/** A content file as it is written: its front matter's values as text, and its Markdown. */
export type ContentFile = Readonly<{ fields: Readonly<Record<string, string>>; body: string }>

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/
const FIELD_LINE = /^([a-z_]+):(?: (.*))?$/

/** The front matter and the body of one file's text. `name` names the file in a refusal. */
export function parseContent(text: string, name: string): ContentFile {
  const block = FRONT_MATTER.exec(text)
  if (!block?.[1]) throw new Error(`${name}.md has no front matter`)
  const fields: Record<string, string> = {}
  for (const line of block[1].split("\n")) {
    const match = FIELD_LINE.exec(line)
    if (!match?.[1]) throw new Error(`${name}.md: not a key: value line: ${line}`)
    fields[match[1]] = match[2] ?? ""
  }
  return { fields, body: text.slice(block[0].length) }
}

/** An address a craft's page writes into its HTML: a source's link, or its photograph. */
const HttpsAddress = z.url({ protocol: /^https$/ })

/**
 * A source a craft's page cites: its title, which alone is linked, who published it, the page it
 * was read from when it is a page (a book has none), and the day it was read when that was
 * recorded.
 */
const Source = z.object({
  title: z.string().min(1),
  publisher: z.string().min(1).optional(),
  url: HttpsAddress.optional(),
  accessed_on: z.iso.date().optional(),
})
export type Source = z.infer<typeof Source>

/** A list written as one line of JSON in the front matter, parsed and then held to its schema. */
function jsonLine<Schema extends z.ZodType>(schema: Schema) {
  return z
    .string()
    .transform((text, context): unknown => {
      try {
        return JSON.parse(text)
      } catch {
        context.addIssue({ code: "custom", message: "not one line of JSON" })
        return z.NEVER
      }
    })
    .pipe(schema)
}

/**
 * A craft file's front matter: the summary its page and its search result read; the photograph of
 * the craft being made, blank until the owner supplies one, with its alt text, its credit, its
 * licence and whether that licence asks for the credit to show; the sources the body draws on; and
 * the day the text was last checked. A photograph without words for a screen reader is refused, and
 * so are an address off https and a licence that asks for a credit the file doesn't give.
 */
export const CraftContent = z
  .object({
    summary: z.string().min(1),
    hero_image: z.union([z.literal(""), HttpsAddress]),
    hero_alt: z.string(),
    hero_credit: z.string(),
    hero_licence: z.string(),
    hero_requires_attribution: z.enum(["", "true", "false"]),
    sources: jsonLine(z.array(Source).min(1)),
    last_updated: z.iso.date(),
  })
  .superRefine((fields, context) => {
    const refuse = (key: string, message: string) =>
      context.addIssue({ code: "custom", message: `${key}: ${message}`, path: [key] })
    if (fields.hero_image === "") return
    if (fields.hero_alt === "") refuse("hero_alt", "a photograph needs alt text")
    if (fields.hero_requires_attribution === "true" && fields.hero_credit === "") {
      refuse("hero_credit", "a licence that requires attribution needs a credit")
    }
  })
  .transform((fields) => ({
    hero:
      fields.hero_image === ""
        ? null
        : {
            url: fields.hero_image,
            alt: fields.hero_alt,
            credit: fields.hero_credit || null,
            requires_attribution: fields.hero_requires_attribution === "true",
          },
    summary: fields.summary,
    sources: fields.sources,
    last_updated: fields.last_updated,
  }))

/** One craft's file, typed, with its Markdown body. */
export type CraftContentDTO = z.infer<typeof CraftContent> & Readonly<{ body: string }>

/** One line of words in the front matter, which a page can't go without. */
const line = z.string().trim().min(1)

/**
 * What every information page's file gives: its title, which is its h1, its lead, which may name a
 * business setting as the body does, and the day its words last changed, which a policy shows.
 */
export const InfoPageContent = z.object({ title: line, lead: line, last_updated: z.iso.date() })

/** The policies, each a file under content/policies/. Privacy comes with slice 78. */
export type PolicyKind = "delivery-and-returns" | "cash-on-delivery" | "terms" | "grievance"

export type PolicyContentDTO = z.infer<typeof InfoPageContent> & Readonly<{ body: string }>

/** One policy's file, typed, with its Markdown body. */
export async function readPolicyContent(kind: PolicyKind): Promise<PolicyContentDTO> {
  "use cache"
  cacheLife("hours")
  const { fields, body } = await readContent(`policies/${kind}`)
  return { ...InfoPageContent.parse(fields), body }
}

/** A question Help answers: its words, the anchor they make, and its answer in Markdown. */
export type FaqQuestion = Readonly<{ anchor: string; question: string; answer: string }>

/** A heading's anchor: "Where's my order?" is `wheres-my-order`, "Returns" is `returns`. */
export const sectionAnchor = (heading: string): string => slugify(heading.replace(/['’]/g, ""))

/** Help's questions, from its body: each `## ` heading asks one, and what follows answers it. */
export function faqQuestions(body: string): FaqQuestion[] {
  const [before = "", ...sections] = body.split(/^## /m)
  if (before.trim() !== "") throw new Error("help.md: words before the first question")
  return sections.map((section) => {
    const [question = "", ...rest] = section.split("\n")
    const answer = rest.join("\n").trim()
    if (answer === "") throw new Error(`help.md: no answer to ${question}`)
    return { anchor: sectionAnchor(question), question: question.trim(), answer }
  })
}

/** Help's own lines: what each way to reach the stall is good for, and the grievance card's. */
const HelpFields = InfoPageContent.extend({
  whatsapp_line: line,
  email_line: line,
  phone_line: line,
  grievance_line: line,
})

export type HelpContentDTO = z.infer<typeof HelpFields> &
  Readonly<{ questions: readonly FaqQuestion[] }>

export async function readHelpContent(): Promise<HelpContentDTO> {
  "use cache"
  cacheLife("hours")
  const { fields, body } = await readContent("help")
  return { ...HelpFields.parse(fields), questions: faqQuestions(body) }
}

const AboutFields = InfoPageContent.extend({ crafts_line: line })

export type AboutContentDTO = z.infer<typeof AboutFields> &
  Readonly<{
    /**
     * "Who runs the stall", the body's Markdown: the owner's own words, or null while there are
     * none.
     */
    owner: string | null
    /** "How the stall works", in About's fuller words where it has them. */
    statements: StallStatement[]
  }>

export async function readAboutContent(): Promise<AboutContentDTO> {
  "use cache"
  cacheLife("hours")
  const { fields, body } = await readContent("about")
  return {
    ...AboutFields.parse(fields),
    owner: body.trim() || null,
    statements: AboutStatements.parse(fields),
  }
}

/**
 * "How the stall works": three statements in About's front matter, each a title, one or two
 * sentences, the fuller wording About gives it when it has one, and who said so and when. The
 * source stays in the file, for whoever changes the words.
 */
const STATEMENTS = ["sourcing", "photography", "packing"] as const

const Statement = jsonLine(
  z.object({
    title: line,
    statement: line,
    in_full: line.optional(),
    source: line,
  })
)

export const AboutStatements = z
  .object({ sourcing: Statement, photography: Statement, packing: Statement })
  .transform((fields) => STATEMENTS.map((key) => ({ key, ...fields[key] })))

export type StallStatement = z.infer<typeof AboutStatements>[number]

export async function readStallStatements(): Promise<StallStatement[]> {
  "use cache"
  cacheLife("hours")
  return AboutStatements.parse((await readContent("about")).fields)
}

/** `next dev`, `next start` and vitest all run with the storefront's folder as their own. */
const contentPath = (name: string) => path.join(process.cwd(), "content", `${name}.md`)

/** One file of the content folder, by its name without the extension. */
export async function readContent(name: string): Promise<ContentFile> {
  return parseContent(await readFile(contentPath(name), "utf8"), name)
}

const isMissingFile = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT"

/**
 * One craft's file by its handle, or null when the craft has no file, so its page answers not
 * found. The handle becomes part of a path on the disk, so it must be one of the craft registry's,
 * whoever hands it over: a text from an address, or from a backend's answer, that no craft has as
 * its handle reads nothing.
 */
export async function readCraftContent(handle: string): Promise<CraftContentDTO | null> {
  const craft = craftByHandle(handle)
  return craft ? craftFile(craft.handle) : null
}

/** The file of a craft of the registry, kept for hours. */
async function craftFile(handle: Craft["handle"]): Promise<CraftContentDTO | null> {
  "use cache"
  cacheLife("hours")
  try {
    const { fields, body } = await readContent(`crafts/${handle}`)
    return { ...CraftContent.parse(fields), body }
  } catch (error) {
    if (isMissingFile(error)) return null
    throw error
  }
}
