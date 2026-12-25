import { expect, type Page } from "@playwright/test"

// What the About editor's cases share (ADR 0175): where the editor is, its places and their limits,
// and the ways an operator types in it and saves.

export const EDITOR = "/app/settings/about"

/**
 * Every place's name, the most letters it takes, and its key in a saved version, in the page's order:
 * issue 379's table, which the browser's cases hold the editor to.
 */
export const PLACES = [
  ["Greeting", 24, "greeting"],
  ["Title", 40, "title"],
  ["Lead", 200, "lead"],
  ["First button", 24, "first_button"],
  ["First section's heading", 40, "owner_heading"],
  ["First section's text", 800, "owner_text"],
  ["Second section's heading", 40, "works_heading"],
  ["First statement's title", 40, "first_statement_title"],
  ["First statement's text", 260, "first_statement_text"],
  ["Second statement's title", 40, "second_statement_title"],
  ["Second statement's text", 260, "second_statement_text"],
  ["Third statement's title", 40, "third_statement_title"],
  ["Third statement's text", 260, "third_statement_text"],
  ["Last section's heading", 40, "close_heading"],
  ["Closing line", 120, "close_line"],
  ["Last button", 24, "last_button"],
] as const

/** The words of one place, by its name, in the drawing that is shown. */
export const wordsAt = (page: Page, place: string) =>
  page.getByRole("tabpanel").getByRole("textbox", { name: place, exact: true })

export const saveButton = (page: Page) => page.getByRole("button", { name: "Save", exact: true })

/** What Admin says in a corner of the page, which goes once it is read. */
export const says = (page: Page, sentence: string) => page.getByText(sentence, { exact: true })

/** Types over a place's words, letter by letter. */
export async function typeOver(page: Page, place: string, words: string) {
  await wordsAt(page, place).click()
  await page.keyboard.press("ControlOrMeta+A")
  await page.keyboard.type(words)
  await expect(wordsAt(page, place)).toHaveText(words)
}

/** Every save the editor sends from here on. */
export function savesOf(page: Page) {
  const sent: string[] = []
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/admin/pages/about")) {
      sent.push(request.url())
    }
  })
  return sent
}
