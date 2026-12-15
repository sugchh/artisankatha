import { readFile } from "node:fs/promises"
import path from "node:path"

import { craftByHandle, type Craft } from "@artisankatha/shared"
import { cacheLife } from "next/cache"
import { z } from "zod"

// The content files: content/crafts/*.md, one for each craft, each a block of `key: value` lines
// between two `---` lines and the Markdown body after it. A list is written as one line of JSON, and
// a blank value means none. The files ship with a release and are changed in a pull request, so the
// reader below keeps each for hours under no tag: a release starts with an empty cache, and
// `next dev` shows an edit after a restart. The information pages' files, and the business values
// their words name, come with slice 46.

/** A content file as it is written: its front matter's values as text, and its Markdown. */
type ContentFile = Readonly<{ fields: Readonly<Record<string, string>>; body: string }>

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

/** `next dev`, `next start` and vitest all run with the storefront's folder as their own. */
const contentPath = (name: string) => path.join(process.cwd(), "content", `${name}.md`)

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
  const name = `crafts/${handle}`
  try {
    const { fields, body } = parseContent(await readFile(contentPath(name), "utf8"), name)
    return { ...CraftContent.parse(fields), body }
  } catch (error) {
    if (isMissingFile(error)) return null
    throw error
  }
}
