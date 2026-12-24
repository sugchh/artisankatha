import { expect, test, type Page } from "@playwright/test"

import { adminApi, signInToAdmin } from "../admin-api"
import { saveAbout } from "../stack/about"
import { STOREFRONT } from "../stack/addresses"

// The operator types over About's words in Admin and saves (ADR 0175). A case that saves a version
// leaves the release's words saved, as every case of About's does.

const EDITOR = "/app/settings/about"

/** The words of one place, by its name, in the drawing that is shown. */
const wordsAt = (page: Page, place: string) =>
  page.getByRole("tabpanel").getByRole("textbox", { name: place, exact: true })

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
