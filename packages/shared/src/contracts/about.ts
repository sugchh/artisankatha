import { z } from "zod"

import {
  ABOUT_ALT_LIMIT,
  ABOUT_PHOTOGRAPH_COUNT,
  ABOUT_PLACES,
  type AboutPlace,
} from "../pages/about"

// What the About editor saves and the storefront draws (ADR 0175): every word of the page, and its
// six photographs. The editor, the save and the storefront's read all run this one schema, and the
// refusals are the operator's sentences, each with the name of its place. Then what the routes
// answer: GET and POST /admin/pages/about, whose body is an AboutV1, and GET /store/pages/about.

/** Why a place can't take these words, or null when it can. */
function problemOf(name: string, limit: number, words: string): string | null {
  if (words === "") return `${name} is empty.`
  if (words.includes("\0")) return `${name} holds a character the store can't keep.`
  if (words.length > limit) {
    return `${name} has ${words.length} letters, and takes ${limit} at most.`
  }
  return null
}

/** The words of one place, trimmed. */
const wordsOf = ({ name, limit, paragraphs }: (typeof ABOUT_PLACES)[AboutPlace]) =>
  z
    .string()
    .trim()
    .superRefine((words, context) => {
      const message =
        problemOf(name, limit, words) ??
        (!paragraphs && /[\r\n]/.test(words) ? `${name} takes no line break.` : null)
      if (message) context.addIssue({ code: "custom", message })
    })

const isWebAddress = (address: string) =>
  !address.includes("\0") && URL.canParse(address) && /^https?:$/.test(new URL(address).protocol)

/** The six photographs in their order, each an address and its alt text. */
const Photographs = z
  .array(z.object({ url: z.string().trim(), alt: z.string().trim() }))
  .superRefine((photographs, context) => {
    if (photographs.length !== ABOUT_PHOTOGRAPH_COUNT) {
      context.addIssue({
        code: "custom",
        message: `About shows ${ABOUT_PHOTOGRAPH_COUNT} photographs, and this has ${photographs.length}.`,
      })
    }
    photographs.forEach(({ url, alt }, at) => {
      const name = `Photograph ${at + 1}`
      if (!isWebAddress(url)) {
        context.addIssue({
          code: "custom",
          message: `${name} has no web address.`,
          path: [at, "url"],
        })
      }
      // A piece's alt text can hold a line break, so this takes one too.
      const message = problemOf(`${name}'s alt text`, ABOUT_ALT_LIMIT, alt)
      if (message) context.addIssue({ code: "custom", message, path: [at, "alt"] })
    })
  })

/** What one saved version of About holds. */
export const AboutV1 = z.object({
  words: z.object(
    Object.fromEntries(
      Object.entries(ABOUT_PLACES).map(([place, rules]) => [place, wordsOf(rules)])
    ) as Record<AboutPlace, ReturnType<typeof wordsOf>>
  ),
  photographs: Photographs,
})
export type About = z.infer<typeof AboutV1>
export type AboutPhotograph = About["photographs"][number]

/** A saved version of About: what it holds, and when it was saved, as an ISO date and time. */
export type AboutVersionDTO = Readonly<{ id: string; saved_at: string; content: About }>

/**
 * The saved versions, newest first, so the first is the live one, and none before the first save. And
 * what goes before a photograph's address for its 480 px copy, which is all that the editor loads: the
 * shop's own resizer, or nothing on a store that has none.
 */
export type AboutVersionsDTO = Readonly<{
  versions: readonly AboutVersionDTO[]
  small_copies_at: string
}>

/**
 * What a save answers: the version it made, which is now the live one, and whether the storefront was
 * told of it. One that wasn't can show the version before for as long as Next.js keeps it.
 */
export type AboutVersionAnswer = Readonly<{ version: AboutVersionDTO; storefront_told: boolean }>

/** What the storefront reads: the live version's content, or null before the first save. */
export const LiveAboutResponse = z.object({ about: AboutV1.nullable() })
export type LiveAboutDTO = z.infer<typeof LiveAboutResponse>
