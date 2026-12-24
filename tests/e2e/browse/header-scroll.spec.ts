import { expect, test, type Locator, type Page } from "@playwright/test"

import { checkoutFrom } from "../checkout/journey"
import {
  enlargeText,
  expectNoOverflow,
  filterSheet,
  filtersButton,
  headerRow,
  waitForStillPage,
  waitForStreamedSections,
} from "./checks"

// The store's own (ADR 0158): the header's top row leaves on the way down the page and comes back
// alone on the way up. The whole header stands at the page's top. The old store's row stayed at
// every scroll, so its cases (shell.spec.ts) read the row while it is shown.
//
// Chrome and Edge hide the row in CSS, and Safari and Firefox with a script. Chromium runs both
// here: `asSafari` takes the CSS answer away before the page loads, so the script takes over.

const nav = (page: Page) =>
  page.getByRole("banner").getByRole("navigation", { name: "Primary", includeHidden: true })

/** The box's top, once it has stopped moving. */
async function expectTop(box: Locator, top: number) {
  await expect.poll(async () => Math.round((await box.boundingBox())!.y)).toBe(top)
}

const height = async (box: Locator) => (await box.boundingBox())!.height

/** The page as Safari and Firefox read it: no answer in CSS to which way it scrolled. */
async function asSafari(page: Page) {
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS)
    CSS.supports = (...query: [string, string?]) =>
      query[0] === "container-type" && query[1] === "scroll-state"
        ? false
        : (supports as (...query: unknown[]) => boolean)(...query)
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style")
      style.textContent = "html { container-type: normal !important }"
      document.head.append(style)
    })
  })
}

async function openShop(page: Page) {
  await page.goto("/shop")
  await waitForStreamedSections(page)
  await page.mouse.move(200, 400)
}

for (const [browser, prepare] of [
  ["in CSS", async () => {}],
  ["with the script, as in Safari", asSafari],
] as const) {
  test(`the header's row leaves on the way down, comes back alone on the way up, and the page's top has the whole header, ${browser}`, async ({
    page,
    isMobile,
  }) => {
    await prepare(page)
    await openShop(page)
    const row = headerRow(page)
    const main = page.getByRole("main")
    const rowHeight = await height(row)
    const top = (await row.boundingBox())!.y
    const headerEnd = (await main.boundingBox())!.y

    // The row holds the top of the screen until the whole header has scrolled by, so nothing is
    // ever left open between the announcement and the navigation.
    await page.mouse.wheel(0, top + 10)
    await expectTop(row, 0)
    await page.mouse.wheel(0, headerEnd - top - 20)
    await expectTop(main, 10)
    await expectTop(row, 0)

    // Then it leaves, and stays away all the way down.
    await page.mouse.wheel(0, 200)
    await expectTop(row, -rowHeight)
    await page.mouse.wheel(0, 600)
    await expectTop(row, -rowHeight)

    // A little way up brings the row alone. The navigation stays off the screen.
    await page.mouse.wheel(0, -40)
    await expectTop(row, 0)
    if (!isMobile) {
      const strip = (await nav(page).boundingBox())!
      expect(strip.y + strip.height).toBeLessThanOrEqual(0)
    }
    await expectNoOverflow(page)
    await page.mouse.wheel(0, 100)
    await expectTop(row, -rowHeight)

    // At the page's top everything is where it was, by a jump from below or scrolled there.
    await page.evaluate(() => window.scrollTo(0, 0))
    await expectTop(row, top)
    await page.mouse.wheel(0, 900)
    await expectTop(row, -rowHeight)
    await page.mouse.wheel(0, -5000)
    await expectTop(row, top)
    await expectTop(main, headerEnd)
  })

  test(`the header's row comes back for the keyboard, and stays while a control in it has the focus, ${browser}`, async ({
    page,
  }) => {
    await prepare(page)
    await openShop(page)
    const row = headerRow(page)
    const rowHeight = await height(row)
    await page.mouse.wheel(0, 900)
    await expectTop(row, -rowHeight)
    const bag = page.getByRole("banner").getByRole("link", { name: /^Bag/ })
    await page.keyboard.press("Tab")
    await bag.focus()
    await expectTop(row, 0)
    // Where the focus went back in by a press of the mouse, the row doesn't stay for it.
    await page.mouse.wheel(0, 200)
    await expectTop(row, 0)
    await page.keyboard.press("Tab")
    await page.mouse.wheel(0, 200)
    await expectTop(row, -rowHeight)
  })
}

test("the checkout's row stays on the way down, and leaves again on the page after it", async ({
  page,
}) => {
  await checkoutFrom(page, "/products/sky-blue-floral-diary")
  await page.mouse.move(200, 400)
  const row = headerRow(page)
  const rowHeight = await height(row)
  await page.mouse.wheel(0, 400)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400)
  await expectTop(row, 0)
  // Next keeps the checkout hidden in the document after the shopper leaves it.
  await page
    .getByRole("banner")
    .getByRole("link", { name: "artisankatha, home" })
    .filter({ visible: true })
    .click()
  await expect(page).toHaveURL("/")
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.mouse.wheel(0, 700)
  await expectTop(row, -rowHeight)
})

test("under reduced motion the header's row fades where it stands, and lets a press through to the page", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openShop(page)
  const row = headerRow(page)
  await page.mouse.wheel(0, 900)
  await expect(row).toHaveCSS("opacity", "0")
  await expectTop(row, 0)
  expect(
    await page.evaluate(() => Boolean(document.elementFromPoint(200, 20)?.closest("header")))
  ).toBe(false)
  await page.mouse.wheel(0, -40)
  await expect(row).toHaveCSS("opacity", "1")
})

test("the page under the header's row takes every press, at the page's top and scrolled", async ({
  page,
}) => {
  await openShop(page)
  // The row sticks inside a taller box whose foot lies over the page (shell-islands.tsx).
  const covered = () =>
    page.evaluate(() => {
      const [row] = document.querySelectorAll("body > header > div > div")
      const under = row!.getBoundingClientRect().bottom
      const pin = row!.parentElement!
      return [2, 40, 80, 120].filter((down) => {
        const hit = document.elementFromPoint(200, under + down)
        return hit === pin || hit === row
      })
    })
  expect(await covered()).toEqual([])
  await page.mouse.wheel(0, 700)
  await page.mouse.wheel(0, -40)
  await expectTop(headerRow(page), 0)
  expect(await covered()).toEqual([])
})

// The field stands in the room that the root's scroll padding keeps for the row, so the browser took
// the caret for hidden and scrolled the page up 61 px at each letter (ADR 0178).
test("a word typed in the header's search leaves the page where it stands", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 1,024 px the header's search is an icon")
  await openShop(page)
  await page.mouse.wheel(0, 1200)
  await page.mouse.wheel(0, -40)
  await expectTop(headerRow(page), 0)
  const place = await page.evaluate(() => window.scrollY)
  const field = page.getByRole("banner").getByRole("searchbox", { name: "Search the stall" })
  // By the mouse and the keyboard themselves: a locator's own click first brings its field to the
  // middle of the screen.
  const box = (await field.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.type("Dhokra")
  await expect(field).toHaveValue("Dhokra")
  await waitForStillPage(page)
  expect(await page.evaluate(() => window.scrollY)).toBe(place)
})

// With the text at twice its size the header scrolls away with the page, so the first letter brings
// the field back, whole and with room for its focus ring.
test("at twice the text's size a word typed after a scroll brings the header's search back whole", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 1,024 px the header's search is an icon")
  await openShop(page)
  await enlargeText(page, 200)
  const field = page.getByRole("banner").getByRole("searchbox", { name: "Search the stall" })
  await field.click()
  await page.mouse.move(200, 400)
  await page.mouse.wheel(0, 900)
  await expect(field).not.toBeInViewport()
  await page.keyboard.type("Dhokra")
  await expect(field).toHaveValue("Dhokra")
  await waitForStillPage(page)
  expect((await field.boundingBox())!.y).toBeGreaterThan(5)
})

test("a sheet opened while the header's row is away leaves it away", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the filter sheet is a phone's")
  await openShop(page)
  const row = headerRow(page)
  const rowHeight = await height(row)
  const filters = filtersButton(page.getByRole("main"))
  // The Filters button 120 px under the screen's top, with the page last scrolled down.
  await page.mouse.wheel(0, (await filters.boundingBox())!.y - 120)
  await expectTop(row, -rowHeight)
  await filters.click()
  await expect(filterSheet(page)).toBeVisible()
  await expectTop(row, -rowHeight)
  await page.keyboard.press("Escape")
  await expect(filterSheet(page)).toBeHidden()
  await expectTop(row, -rowHeight)
})
