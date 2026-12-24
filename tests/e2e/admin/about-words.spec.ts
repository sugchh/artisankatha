import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

import { adminApi, signInToAdmin } from "../admin-api"
import { saveAbout } from "../stack/about"
import { STOREFRONT } from "../stack/addresses"

// The operator types over About's words in Admin and saves (ADR 0175). A case that saves a version
// leaves the release's words saved, as every case of About's does.

const EDITOR = "/app/settings/about"

/** The words of one place, by its name, in the drawing that is shown. */
const wordsAt = (page: Page, place: string) =>
  page.getByRole("tabpanel").getByRole("textbox", { name: place, exact: true })

/** Every place's name and the most letters it takes, in the page's order (issue 379's table). */
const PLACES = [
  ["Greeting", 24],
  ["Title", 40],
  ["Lead", 200],
  ["First button", 24],
  ["First section's heading", 40],
  ["First section's text", 800],
  ["Second section's heading", 40],
  ["First statement's title", 40],
  ["First statement's text", 260],
  ["Second statement's title", 40],
  ["Second statement's text", 260],
  ["Third statement's title", 40],
  ["Third statement's text", 260],
  ["Last section's heading", 40],
  ["Closing line", 120],
  ["Last button", 24],
] as const

const saveButton = (page: Page) => page.getByRole("button", { name: "Save", exact: true })

/** Types over a place's words, letter by letter. */
async function typeOver(page: Page, place: string, words: string) {
  await wordsAt(page, place).click()
  await page.keyboard.press("ControlOrMeta+A")
  await page.keyboard.type(words)
  await expect(wordsAt(page, place)).toHaveText(words)
}

test("the operator changes the greeting and a button, and the store shows both at the next visit", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await saveAbout(api)
  const shopper = await page.context().newPage()
  const main = shopper.getByRole("main")
  /** All that the home and the footer say. */
  const elsewhere = async () => {
    await shopper.goto(STOREFRONT)
    await expect(main.getByRole("region", { name: "How the stall works" })).toBeVisible()
    return [await main.innerText(), await shopper.getByRole("contentinfo").innerText()]
  }
  const before = await elsewhere()

  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
    await expect(saveButton(page)).toBeDisabled()
    await typeOver(page, "Greeting", "Vanakkam!")
    await typeOver(page, "First button", "Look around")
    await saveButton(page).click()
    await expect(page.getByText("The About page is saved")).toBeVisible()
    await expect(saveButton(page)).toBeDisabled()

    await shopper.goto(`${STOREFRONT}/about`)
    await expect(main.getByText("Vanakkam!", { exact: true })).toBeVisible()
    await expect(main.getByRole("link", { name: "Look around" })).toHaveAttribute("href", "/shop")
    // The last button has words of its own, which nobody changed.
    await expect(main.getByRole("link", { name: "See what's new" })).toHaveAttribute(
      "href",
      "/shop"
    )
    expect(await elsewhere()).toEqual(before)
  } finally {
    await saveAbout(api)
  }
})

/** Opens the editor on the release's words. A case that saves nothing leaves nothing to put back. */
async function openEditor(page: Page, request: APIRequestContext) {
  await saveAbout(await adminApi(request))
  await signInToAdmin(page)
  await page.goto(EDITOR)
  await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
}

/** Puts these words in a place at once, as a text put in by a program would come. */
async function fill(page: Page, place: string, words: string) {
  await wordsAt(page, place).click()
  await page.keyboard.press("ControlOrMeta+A")
  await page.keyboard.insertText(words)
  await expect(wordsAt(page, place)).toHaveText(words)
}

/** Moves the caret so many letters left of the end of the place that is typed in. */
async function lettersFromTheEnd(page: Page, letters: number) {
  await page.keyboard.press("ControlOrMeta+ArrowDown")
  for (let at = 0; at < letters; at++) await page.keyboard.press("ArrowLeft")
}

test("the keyboard alone reaches every place by its name, changes it and saves, and nothing else is typed in", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const places = page.getByRole("main").getByRole("textbox")
  await expect(places).toHaveCount(PLACES.length)

  await page.getByRole("tab", { name: "Phone" }).focus()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("tabpanel")).toBeFocused()
  await page.keyboard.type("Nothing here takes a letter")
  for (const [at, [name]] of PLACES.entries()) {
    await page.keyboard.press("Tab")
    const place = places.nth(at)
    await expect(place).toBeFocused()
    await expect(place).toHaveAccessibleName(name)
    const before = await place.innerText()
    await page.keyboard.type("A ")
    expect(await place.innerText()).toBe(`A ${before}`)
  }
  try {
    for (let back = 0; back <= PLACES.length; back++) await page.keyboard.press("Shift+Tab")
    await expect(saveButton(page)).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByText("The About page is saved")).toBeVisible()
  } finally {
    await saveAbout(await adminApi(request))
  }
})

test("a place takes no letter past its limit, and the caret stays where it is", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  for (const [name, limit] of PLACES) {
    await test.step(name, async () => {
      const full = "abcdefghij".repeat(limit / 10 + 1).slice(0, limit)
      await fill(page, name, full)
      await page.keyboard.type("XY")
      await expect(wordsAt(page, name)).toHaveText(full)

      // In the middle too. The letter that goes is the one before the caret, and there is room again.
      await lettersFromTheEnd(page, 5)
      await page.keyboard.type("X")
      await page.keyboard.press("Backspace")
      await page.keyboard.type("YZ")
      await expect(wordsAt(page, name)).toHaveText(
        `${full.slice(0, limit - 6)}Y${full.slice(limit - 5)}`
      )
      // A letter over words that are chosen takes their room.
      await page.keyboard.press("Shift+ArrowLeft")
      await page.keyboard.press("Shift+ArrowLeft")
      await page.keyboard.type("123")
      await expect(wordsAt(page, name)).toHaveText(
        `${full.slice(0, limit - 7)}12${full.slice(limit - 5)}`
      )
    })
  }
})
