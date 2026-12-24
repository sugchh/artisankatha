import { BUSINESS } from "../business"

// The About page as data (ADR 0175): the places whose words the operator changes, how many
// photographs it shows, and the release's words. Admin's About editor, the backend's save and the
// storefront all read these. The schema of a whole saved version is AboutV1 in contracts/about.ts.

/**
 * One place's name, as Admin and a refusal give it, the most letters it takes, and whether its text has
 * paragraphs (paragraphsOf). A place without them is one line.
 */
type Place = Readonly<{ name: string; limit: number; paragraphs?: true }>

const PLACES = {
  greeting: { name: "Greeting", limit: 24 },
  title: { name: "Title", limit: 40 },
  lead: { name: "Lead", limit: 200 },
  first_button: { name: "First button", limit: 24 },
  owner_heading: { name: "First section's heading", limit: 40 },
  owner_text: { name: "First section's text", limit: 800, paragraphs: true },
  works_heading: { name: "Second section's heading", limit: 40 },
  first_statement_title: { name: "First statement's title", limit: 40 },
  first_statement_text: { name: "First statement's text", limit: 260 },
  second_statement_title: { name: "Second statement's title", limit: 40 },
  second_statement_text: { name: "Second statement's text", limit: 260 },
  third_statement_title: { name: "Third statement's title", limit: 40 },
  third_statement_text: { name: "Third statement's text", limit: 260 },
  close_heading: { name: "Last section's heading", limit: 40 },
  close_line: { name: "Closing line", limit: 120 },
  last_button: { name: "Last button", limit: 24 },
} as const satisfies Record<string, Place>

export type AboutPlace = keyof typeof PLACES
/** Every place of About that holds words, in the page's order. */
export const ABOUT_PLACES: Readonly<Record<AboutPlace, Place>> = PLACES

/** The words of every place. */
export type AboutWords = Readonly<Record<AboutPlace, string>>

/** How many photographs a saved version holds. */
export const ABOUT_PHOTOGRAPH_COUNT = 6
/** The most letters in a photograph's alt text. */
export const ABOUT_ALT_LIMIT = 300

/** The release's words: what About says while the store has no saved version of it to show. */
export const ABOUT_RELEASE_WORDS: AboutWords = {
  greeting: "Namaskar!",
  title: "About the stall",
  lead: "We sell pieces from the crafts of India, starting with West Bengal, and send them anywhere in the country.",
  first_button: "See what's new",
  owner_heading: "Who runs the stall",
  owner_text: `${BUSINESS.blurb}\n\n${BUSINESS.legal_name}, under ${BUSINESS.project_of}, sells you the pieces and writes your invoice.`,
  works_heading: "How the stall works",
  // The owner confirmed the first and the third statement on 15 October 2026, and the second on 21
  // October.
  first_statement_title: "Bought from the makers",
  first_statement_text:
    "We buy every piece from the people who make it, or from those who work with them.",
  second_statement_title: "Photographed as it is",
  second_statement_text:
    "We take every photograph ourselves. A one-of-a-kind piece is shown itself, and a small-batch piece shows its batch, as its page says. Nothing is computer-generated or from a stock library.",
  third_statement_title: "Wrapped and boxed",
  third_statement_text: "Each piece goes out wrapped in paper, packed in a card box.",
  close_heading: "Come and look around",
  close_line: "Every piece in the stall, newest first.",
  last_button: "See what's new",
}

// Spaces, and the characters that draw nothing: Unicode's own list of those, the control characters,
// and Braille's blank, which neither names.
const NOTHING_TO_SEE = /^[\s\p{Default_Ignorable_Code_Point}\p{Cc}\u2800]*$/u

/** Whether a text shows nothing, such as a zero-width space that came with a paste. */
export const isBlank = (text: string) => NOTHING_TO_SEE.test(text)

/** A text's paragraphs: each line break starts a new one, and a line that shows nothing is none. */
export function paragraphsOf(text: string): string[] {
  return text
    .split(/[\r\n]+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => !isBlank(paragraph))
}
