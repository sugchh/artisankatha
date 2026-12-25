import { expect, test, type Locator } from "@playwright/test"

import { adminApi, signInToAdmin } from "../admin-api"
import { enlargeText, expectTextInsideBoxes } from "../browse/checks"
import { RELEASE_WORDS, forgetAbout, saveAbout } from "../stack/about"
import {
  FILLINGS,
  SCREENS,
  adminsDrawing,
  differences,
  drawingFor,
  storesDrawing,
  type Screen,
} from "./about-drawings"
import { EDITOR } from "./about-editor"
import { expectAdminAccessible, expectNoSidewaysScroll } from "./checks"

// The About editor (ADR 0175): the page in Admin's Settings that draws About as a shopper sees it.
// A case that saves a version leaves the release's words saved, as every case of About's does.

/** All that a drawing says, in the page's order: a paragraph is a line of its own. */
const saidBy = (words: typeof RELEASE_WORDS) => Object.values(words).join("").replaceAll("\n\n", "")

/** A frame that waits for its photograph. */
const emptyFrames = (drawing: Locator) => drawing.getByLabel(/^Photograph [1-6], empty$/)

test("before the first save Admin draws About with the release's words and six empty frames", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await forgetAbout(api)
  try {
    await signInToAdmin(page)
    await page.goto("/app/settings")
    await expect(page.getByRole("heading", { name: "Store", level: 1 })).toBeVisible()
    // At Admin's phone width the settings' menu is behind the button at the top.
    await page.getByRole("button").first().click()
    await page.getByRole("link", { name: "About page" }).click()
    await expect(page.getByRole("heading", { name: "About page", level: 1 })).toBeVisible()

    // Admin's phone opens on the drawing of a phone.
    await expect(page.getByRole("tab", { name: "Phone" })).toHaveAttribute("aria-selected", "true")
    for (const screen of ["Phone", "Laptop"] as const) {
      await page.getByRole("tab", { name: screen }).click()
      const drawing = drawingFor(page, screen)
      await expect(drawing).toHaveText(saidBy(RELEASE_WORDS))
      await expect(emptyFrames(drawing)).toHaveCount(6)
      for (const frame of await emptyFrames(drawing).all()) await expect(frame).toBeVisible()
      await expect(drawing.locator("img")).toHaveCount(0)
      await expectNoSidewaysScroll(page)
      await expectAdminAccessible(page)
    }
  } finally {
    await saveAbout(api)
  }
})

for (const { what, words } of FILLINGS) {
  test(`Admin draws About as the store does, with ${what}`, async ({ page, request }) => {
    const api = await adminApi(request)
    await saveAbout(api, words)
    try {
      await signInToAdmin(page)
      await page.goto(EDITOR)
      const shopper = await page.context().newPage()
      for (const screen of ["Laptop", "Phone"] as const) {
        await test.step(screen, async () => {
          const store = await storesDrawing(shopper, screen)
          expect(store.filter(({ what }) => what.startsWith("photograph"))).toHaveLength(6)
          expect(differences(store, await adminsDrawing(page, screen))).toEqual([])
        })
      }
    } finally {
      await saveAbout(api)
    }
  })
}

test("the comparison names each word of a place that stands 1 px from its twin", async ({
  page,
  request,
}) => {
  await saveAbout(await adminApi(request))
  await signInToAdmin(page)
  await page.goto(EDITOR)
  const store = await storesDrawing(await page.context().newPage(), "Laptop")
  expect(differences(store, await adminsDrawing(page, "Laptop"))).toEqual([])
  await drawingFor(page, "Laptop")
    .getByRole("heading", { name: RELEASE_WORDS.third_statement_title })
    .evaluate((title) => (title.style.transform = "translateY(1px)"))
  expect(differences(store, await adminsDrawing(page, "Laptop"))).toEqual([
    expect.stringMatching(/^"Wrapped" is at .+ on the store, and at .+ in Admin$/),
    expect.stringMatching(/^"and" is at /),
    expect.stringMatching(/^"boxed" is at /),
  ])
})

test("the editor opens on the screen it is read on, and shrinks the page to its room", async ({
  page,
  request,
}) => {
  await saveAbout(await adminApi(request))
  await signInToAdmin(page)
  /** The page as it is drawn, whose own box is as wide as its screen's however small it is shown. */
  const shown = (screen: Screen) =>
    drawingFor(page, screen).evaluate((panel, width) => {
      const drawn = [...panel.querySelectorAll<HTMLElement>("*")].find(
        ({ offsetWidth }) => offsetWidth === width
      )!
      const box = drawn.getBoundingClientRect()
      const room = panel.getBoundingClientRect()
      return { width: box.width, left: box.left - room.left, right: room.right - box.right }
    }, SCREENS[screen].width)
  const other = { Laptop: "Phone", Phone: "Laptop" } as const

  for (const { width, opensOn, room } of [
    { width: 390, opensOn: "Phone", room: 366 },
    { width: 1023, opensOn: "Phone", room: 999 },
    { width: 1024, opensOn: "Laptop", room: 780 },
    { width: 1800, opensOn: "Laptop", room: 1556 },
  ] as const) {
    await test.step(`${width} px`, async () => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(EDITOR)
      const tab = (screen: Screen) => page.getByRole("tab", { name: screen })
      await expect(tab(opensOn)).toHaveAttribute("aria-selected", "true")
      for (const screen of [opensOn, other[opensOn]]) {
        if (screen !== opensOn) {
          await tab(opensOn).focus()
          await page.keyboard.press(opensOn === "Laptop" ? "ArrowRight" : "ArrowLeft")
          await expect(tab(screen)).toBeFocused()
        }
        await expect(drawingFor(page, screen).getByRole("img")).toHaveCount(6)
        // As wide as the page's screen, or as the room where that is narrower, and in its middle.
        const drawn = await shown(screen)
        expect(drawn.width).toBeCloseTo(Math.min(SCREENS[screen].width, room), 0)
        expect(drawn.left).toBeCloseTo(drawn.right, 0)
        expect(drawn.left).toBeGreaterThanOrEqual(-0.5)
        await expectNoSidewaysScroll(page)
        await expectAdminAccessible(page)
        // The bar stays at the top while the page goes by under it.
        await drawingFor(page, screen).getByText(RELEASE_WORDS.close_line).scrollIntoViewIfNeeded()
        await expect(tab(screen)).toBeInViewport()
      }
    })
  }
})

test("with Admin's text at 200 percent the editor's bar holds its words, and nothing runs over", async ({
  page,
  request,
}) => {
  await saveAbout(await adminApi(request))
  await signInToAdmin(page)
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(EDITOR)
    await expect(page.getByRole("tab", { selected: true })).toBeVisible()
    await enlargeText(page, 200)
    await expect(page.getByRole("main").getByRole("img")).toHaveCount(6)
    await expectNoSidewaysScroll(page)
    await expectTextInsideBoxes(page)
  }
})

test("a load of About that fails says so, and Try again draws the page", async ({
  page,
  request,
}) => {
  await saveAbout(await adminApi(request), { greeting: "Vanakkam!" })
  try {
    await signInToAdmin(page)
    const route = "**/admin/pages/about"
    await page.route(route, (request) => request.fulfill({ status: 500, json: {} }))
    await page.goto(EDITOR)
    const editor = drawingFor(page, "Phone")
    await expect(editor.getByRole("alert")).toHaveText("The About page didn't load.")
    await expectNoSidewaysScroll(page)
    await expectAdminAccessible(page)

    // It fails again, and the offer stays.
    const again = editor.getByRole("button", { name: "Try again" })
    const answered = page.waitForResponse(route)
    await again.click()
    await answered
    await expect(editor.getByRole("alert")).toBeVisible()
    await expect(again).toBeEnabled()

    await page.unroute(route)
    await again.click()
    await expect(editor.getByText("Vanakkam!", { exact: true })).toBeVisible()
    await expect(editor.getByRole("alert")).toHaveCount(0)
  } finally {
    await saveAbout(await adminApi(request))
  }
})
