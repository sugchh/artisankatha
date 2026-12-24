import { expect, test, type Page } from "@playwright/test"

import { adminApi, signInToAdmin } from "../admin-api"
import { enlargeText, expectTextInsideBoxes } from "../browse/checks"
import { forgetAbout, saveAbout, sixPhotographs } from "../stack/about"
import { STOREFRONT } from "../stack/addresses"
import { expectAdminAccessible, expectNoSidewaysScroll } from "./checks"
import { createDraftFan } from "./listing-details"

// The operator brings back a saved version of About (ADR 0175): the drawer lists the last 10 saves,
// Bring back puts one in the editor, and Save makes it live. A case that saves a version leaves the
// release's words saved, as every case of About's does.

const EDITOR = "/app/settings/about"

/** The words of one place, by its name, in the drawing that is shown. */
const wordsAt = (page: Page, place: string) =>
  page.getByRole("tabpanel").getByRole("textbox", { name: place, exact: true })

const saveButton = (page: Page) => page.getByRole("button", { name: "Save", exact: true })
const versionsButton = (page: Page) => page.getByRole("button", { name: "Saved versions" })
const drawer = (page: Page) => page.getByRole("dialog", { name: "Saved versions" })
/** The versions in the drawer, in their order. */
const listed = (page: Page) => drawer(page).getByRole("listitem")
const bringBack = (page: Page, at: number) =>
  listed(page)
    .nth(at)
    .getByRole("button", { name: /^Bring back/ })

async function typeOver(page: Page, place: string, words: string) {
  await wordsAt(page, place).click()
  await page.keyboard.press("ControlOrMeta+A")
  await page.keyboard.type(words)
  await expect(wordsAt(page, place)).toHaveText(words)
}

/** Saves what the editor holds, and waits until the store has it. */
async function save(page: Page) {
  const saved = page.waitForResponse(
    (answer) => answer.url().endsWith("/admin/pages/about") && answer.request().method() === "POST"
  )
  await saveButton(page).click()
  expect((await saved).ok()).toBe(true)
  await expect(saveButton(page)).toBeDisabled()
}

test("the operator saves twice and brings the first back, and the store shows it once it is saved", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await saveAbout(api)
  const shopper = await page.context().newPage()
  const expectOnTheStore = async (greeting: string) => {
    await shopper.goto(`${STOREFRONT}/about`)
    await expect(shopper.getByRole("main").getByText(greeting, { exact: true })).toBeVisible()
  }
  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    for (const greeting of ["Vanakkam!", "Nomoshkar!"]) {
      await typeOver(page, "Greeting", greeting)
      await save(page)
    }

    await versionsButton(page).click()
    await expect(listed(page).nth(0)).toContainText("Nomoshkar! About the stall")
    await expect(listed(page).nth(0)).toContainText("Live")
    await expect(listed(page).nth(0).getByRole("button")).toHaveCount(0)
    await expect(listed(page).nth(1)).toContainText("Vanakkam! About the stall")
    await expect(listed(page).nth(1)).not.toContainText("Live")
    await bringBack(page, 1).click()

    await expect(drawer(page)).toBeHidden()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
    await expect(saveButton(page)).toBeEnabled()
    await expectOnTheStore("Nomoshkar!")

    await save(page)
    await expectOnTheStore("Vanakkam!")
    // It is a version of its own, and the one it came from stays.
    await versionsButton(page).click()
    await expect(listed(page).nth(0)).toContainText("Vanakkam!")
    await expect(listed(page).nth(0)).toContainText("Live")
    await expect(listed(page).nth(1)).toContainText("Nomoshkar!")
    await expect(listed(page).nth(2)).toContainText("Vanakkam!")
  } finally {
    await saveAbout(api)
  }
})

test("a version comes back whole, with the photograph of a piece that was deleted since", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const pieceId = await createDraftFan(api, "about-versions-fan", { stocked: null })
  const { product } = (await api.get(`/admin/products/${pieceId}?fields=images.url`)) as {
    product: { images: { url: string }[] }
  }
  const [, ...others] = (await sixPhotographs(api)).reverse()
  const photographs = [{ url: product.images[0]!.url, alt: "A painted palm-leaf fan" }, ...others]
  const words = { title: "Our stall", owner_text: "We are a small team.\n\nWe pack each parcel." }
  try {
    await saveAbout(api, words, photographs)
    await api.delete(`/admin/products/${pieceId}`)
    await saveAbout(api)
    await signInToAdmin(page)
    await page.goto(EDITOR)
    await expect(wordsAt(page, "Title")).toHaveText("About the stall")

    await versionsButton(page).click()
    await bringBack(page, 1).click()

    await expect(wordsAt(page, "Title")).toHaveText("Our stall")
    await expect(wordsAt(page, "First section's text").getByRole("paragraph")).toHaveText([
      "We are a small team.",
      "We pack each parcel.",
    ])
    const drawn = page.getByRole("tabpanel").locator("img")
    const shown = () =>
      drawn.evaluateAll((all: HTMLImageElement[]) => all.map(({ src, alt }) => ({ url: src, alt })))
    await expect.poll(shown).toEqual(photographs)
    await expect(drawn.first()).toHaveJSProperty("complete", true)
    await expect(drawn.first()).not.toHaveJSProperty("naturalWidth", 0)

    await save(page)
    const shopper = await page.context().newPage()
    await shopper.goto(`${STOREFRONT}/about`)
    const main = shopper.getByRole("main")
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("Our stall")
    for (const { alt } of photographs) {
      await expect(main.getByRole("img", { name: alt, exact: true })).toHaveCount(1)
    }
  } finally {
    await saveAbout(api)
  }
})

/** The question before a version replaces unsaved changes. */
const question = (page: Page) =>
  page.getByRole("alertdialog", { name: "Are you sure you want to bring back this version?" })

test("bringing a version back over unsaved changes asks first, and a no leaves them", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await saveAbout(api, { greeting: "Vanakkam!" })
  await saveAbout(api)
  await signInToAdmin(page)
  await page.goto(EDITOR)
  await typeOver(page, "Greeting", "Nomoshkar!")
  await versionsButton(page).click()

  await bringBack(page, 1).click()
  await expect(question(page)).toContainText(
    "You have unsaved changes that will be lost if you bring it back."
  )
  await expectAdminAccessible(page)
  await question(page).getByRole("button", { name: "Cancel" }).click()
  await expect(question(page)).toBeHidden()
  await expect(bringBack(page, 1)).toBeFocused()

  // The Escape key says no as well, to the question alone.
  await page.keyboard.press("Enter")
  await expect(question(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(question(page)).toBeHidden()
  await expect(bringBack(page, 1)).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(drawer(page)).toBeHidden()
  await expect(versionsButton(page)).toBeFocused()
  await expect(wordsAt(page, "Greeting")).toHaveText("Nomoshkar!")

  await page.keyboard.press("Enter")
  await bringBack(page, 1).click()
  await question(page).getByRole("button", { name: "Bring back" }).click()
  await expect(question(page)).toBeHidden()
  await expect(drawer(page)).toBeHidden()
  await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
  await expect(versionsButton(page)).toBeFocused()
  await expect(saveButton(page)).toBeEnabled()
})

test("a version that says what the live one says leaves nothing to save", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await saveAbout(api)
  await saveAbout(api, { greeting: "Vanakkam!" })
  await saveAbout(api)
  await signInToAdmin(page)
  await page.goto(EDITOR)
  await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
  await versionsButton(page).click()
  await bringBack(page, 2).click()
  await expect(drawer(page)).toBeHidden()
  await expect(saveButton(page)).toBeDisabled()

  await typeOver(page, "Greeting", "Nomoshkar!")
  await versionsButton(page).click()
  await bringBack(page, 2).click()
  await question(page).getByRole("button", { name: "Bring back" }).click()
  await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
  await expect(saveButton(page)).toBeDisabled()
})

test("before the first save the drawer says there is none, and after it holds the live one alone", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await forgetAbout(api)
  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    await versionsButton(page).click()
    await expect(drawer(page).getByText("No version is saved yet.")).toBeVisible()
    await expect(listed(page)).toHaveCount(0)
    await expectAdminAccessible(page)
    await drawer(page).getByRole("button", { name: "Close" }).click()

    await saveAbout(api)
    await versionsButton(page).click()
    await expect(listed(page)).toHaveText([/Namaskar! About the stall.*Live$/])
    await expect(listed(page).getByRole("button")).toHaveCount(0)
    await expectAdminAccessible(page)
  } finally {
    await saveAbout(api)
  }
})

test("a save in another tab is in the drawer when the operator comes back, and marked as live", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await saveAbout(api, { greeting: "Vanakkam!" })
  await saveAbout(api)
  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
    await versionsButton(page).click()
    await expect(listed(page).nth(1)).toContainText("Vanakkam!")

    await saveAbout(api, { greeting: "Nomoshkar!" })
    // What a browser says to a tab that is shown again. Here every tab counts as shown.
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    )
    await expect(listed(page).nth(0)).toContainText("Nomoshkar!")
    await expect(listed(page).nth(0)).toContainText("Live")
    await expect(listed(page).nth(1)).toContainText("Namaskar!")
    await expect(bringBack(page, 1)).toBeVisible()
    await page.keyboard.press("Escape")
    // Nothing was changed here, so the editor shows the live page.
    await expect(wordsAt(page, "Greeting")).toHaveText("Nomoshkar!")
    await expect(saveButton(page)).toBeDisabled()

    // The drawer reads the versions again as it opens too. What was typed here stays, and is nothing
    // to save once the other tab saved the same.
    await typeOver(page, "Greeting", "Khamma ghani!")
    await expect(saveButton(page)).toBeEnabled()
    await saveAbout(api, { greeting: "Khamma ghani!" })
    await versionsButton(page).click()
    await expect(listed(page).nth(0)).toContainText("Khamma ghani!")
    await page.keyboard.press("Escape")
    await expect(wordsAt(page, "Greeting")).toHaveText("Khamma ghani!")
    await expect(saveButton(page)).toBeDisabled()

    // A save that nobody here has heard of yet takes nothing from the list that is open.
    await versionsButton(page).click()
    await expect(listed(page).nth(3)).toContainText("Vanakkam!")
    await saveAbout(api, { greeting: "Tashi delek!" })
    await bringBack(page, 3).click()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
    await save(page)
    await versionsButton(page).click()
    await expect(listed(page).nth(0)).toContainText("Vanakkam!")
    await expect(listed(page).nth(1)).toContainText("Tashi delek!")
  } finally {
    await saveAbout(api)
  }
})

test("the drawer holds its longest words, and Admin's text at 200 percent", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  try {
    await saveAbout(api, { greeting: "W".repeat(24), title: "W".repeat(40) })
    await saveAbout(api)
    await signInToAdmin(page)
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto(EDITOR)
      await versionsButton(page).click()
      await expect(listed(page).nth(1)).toContainText("WWW")
      for (const percent of [100, 200]) {
        await enlargeText(page, percent)
        await expectTextInsideBoxes(page, drawer(page))
        /** The rows whose words, or what stands beside them, run out of their room. */
        const crowded = await listed(page).evaluateAll((rows) =>
          rows
            .filter((row) => {
              const words = document.createRange()
              words.selectNodeContents(row.firstElementChild!)
              const room = row.firstElementChild!.getBoundingClientRect().right
              const beside = row.lastElementChild!.getBoundingClientRect().right
              return (
                [...words.getClientRects()].some(({ right }) => right > room + 0.5) ||
                beside > row.getBoundingClientRect().right
              )
            })
            .map((row) => row.textContent)
        )
        expect(crowded, `${width} px at ${percent} percent`).toEqual([])
      }
    }
  } finally {
    await saveAbout(api)
  }
})

test.describe("on a computer set to another time zone", () => {
  test.use({ timezoneId: "America/Los_Angeles" })

  test("the drawer lists the last 10 saves, newest first, each with its day and time in India", async ({
    page,
    request,
  }) => {
    const api = await adminApi(request)
    const content = await saveAbout(api)
    const SAVES = [
      ["2026-12-31T18:31:00.000Z", "1 January 2027, 00:01"],
      ["2026-12-31T18:29:59.000Z", "31 December 2026, 23:59"],
      ["2026-12-31T08:00:00.000Z", "31 December 2026, 13:30"],
      ["2026-12-30T18:30:00.000Z", "31 December 2026, 00:00"],
      ["2026-12-30T06:05:00.000Z", "30 December 2026, 11:35"],
      ["2026-12-29T23:59:00.000Z", "30 December 2026, 05:29"],
      ["2026-12-29T04:00:00.000Z", "29 December 2026, 09:30"],
      ["2026-12-28T19:00:00.000Z", "29 December 2026, 00:30"],
      ["2026-12-28T12:15:00.000Z", "28 December 2026, 17:45"],
      ["2026-12-27T10:00:00.000Z", "27 December 2026, 15:30"],
    ] as const
    await page.route("**/admin/pages/about", (route) =>
      route.fulfill({
        json: {
          versions: SAVES.map(([saved_at], at) => ({ id: `sver_${at}`, saved_at, content })),
        },
      })
    )
    await signInToAdmin(page)
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto(EDITOR)
      await versionsButton(page).click()
      await expect(drawer(page).getByRole("time")).toHaveText(SAVES.map(([, when]) => when))
      await expect(listed(page).nth(0)).toContainText("Live")
      const names = SAVES.slice(1).map(([, when]) => `Bring back the version of ${when}`)
      const buttons = listed(page).getByRole("button")
      await expect(buttons).toHaveCount(names.length)
      for (const [at, name] of names.entries()) {
        await expect(buttons.nth(at)).toHaveAccessibleName(name)
      }
      await expectAdminAccessible(page)
      const over = await drawer(page).evaluate((box) => box.scrollWidth - box.clientWidth)
      expect(over).toBe(0)
      await buttons.last().scrollIntoViewIfNeeded()
      await expect(buttons.last()).toBeInViewport({ ratio: 1 })
      await page.keyboard.press("Escape")
      await expect(drawer(page)).toBeHidden()
      await expectNoSidewaysScroll(page)
    }
  })
})
