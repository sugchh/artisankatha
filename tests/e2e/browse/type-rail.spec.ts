import { expect, test, type Page } from "@playwright/test"

import { enlargeText, expectAccessible, expectNoOverflow, expectPageHeading } from "./checks"

// The Shop by type rail (DESIGN.md, Shop by type; Issue 262), the store's own cases: how many types
// each width shows, the two edges they end on, the mark, All types and its sheet, and which
// photographs the browser asks for. Which type comes before which is the backend's to count, so no
// case names a type's place but Hat's, which sells least of what the seed holds: the checkout's
// cases buy diaries while these run. The shell journey has the pages the rail is on.

const main = (page: Page) => page.getByRole("main").filter({ visible: true })
const rail = (page: Page) => main(page).getByRole("navigation", { name: "Shop by type" })
/** The tiles the row shows at this width, All types among them. */
const tiles = (page: Page) => rail(page).getByRole("listitem").filter({ visible: true })
const allTypes = (page: Page) => rail(page).getByRole("button", { name: "All types" })
const sheet = (page: Page) => page.getByRole("dialog", { name: "Shop by type" })
const marked = (page: Page) => rail(page).locator('[aria-current="page"]')

const WIDTHS = [
  [320, 2],
  [360, 3],
  [375, 3],
  [430, 4],
  [640, 6],
  [768, 6],
  [1024, 8],
  [1280, 10],
  [1440, 12],
] as const

for (const [width, count] of WIDTHS) {
  test(`at ${width} px the row shows ${count} types and All types, from one edge of the page to the other`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the desktop run sets each width itself")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/shop")
    await expect(tiles(page)).toHaveCount(count + 1)
    await expect(tiles(page).last()).toHaveText("All types")
    // The types the server wrote first, in its order: no tile is left out between two others.
    const written = await rail(page)
      .getByRole("listitem")
      .evaluateAll((items) => items.map((item) => item.textContent))
    expect(await tiles(page).allTextContents()).toEqual([...written.slice(0, count), "All types"])

    // Each square stands in a wider item, and still starts and ends on the column's two lines.
    const squares = await tiles(page).evaluateAll((items) =>
      items.map((item) => {
        const { left, right, width, height } = item
          .querySelector("a > span, button > span")!
          .getBoundingClientRect()
        return { left, right, width, height }
      })
    )
    const left = (await main(page).getByRole("heading", { level: 1 }).boundingBox())!.x
    expect(Math.abs(squares[0]!.left - left)).toBeLessThan(1)
    expect(Math.abs(squares.at(-1)!.right - (width - left))).toBeLessThan(1)
    const size = width < 768 ? 56 : 64
    for (const square of squares) expect([square.width, square.height]).toEqual([size, size])

    // The row never scrolls, and it never pushes the page.
    const row = rail(page).getByRole("list")
    expect(await row.evaluate((list) => list.scrollWidth - list.clientWidth)).toBe(0)
    await expectNoOverflow(page)
  })
}

test("the home opens with the same row, over the plate, whose button stays in the first screen", async ({
  page,
}) => {
  await page.goto("/")
  await expect(tiles(page).last()).toHaveText("All types")
  await expect(marked(page)).toHaveCount(0)
  const headline = (await main(page).getByRole("heading", { level: 1 }).boundingBox())!
  const row = (await rail(page).boundingBox())!
  const square = (await tiles(page).first().locator("a > span").first().boundingBox())!
  expect(row.y + row.height).toBeLessThan(headline.y)
  expect(Math.abs(square.x - headline.x)).toBeLessThan(1)
  const action = (await page.getByRole("link", { name: "See the new batch" }).boundingBox())!
  expect(action.y + action.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  await expectNoOverflow(page)

  // The plate's lead photograph is the page's largest paint, so no tile's is preloaded before it.
  const preloads = await page
    .locator('link[rel="preload"][as="image"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("imagesrcset") ?? ""))
  expect(preloads.filter((addresses) => /w=(64|128)&/.test(addresses))).toEqual([])

  await allTypes(page).click()
  await sheet(page).getByRole("link", { name: "Teapot" }).click()
  await expect(page).toHaveURL(/\/shop\?type=teapot$/)
  await expect(sheet(page)).toBeHidden()
})

test("the type that alone narrows the shop is marked, in the last place before All types when the row has no other for it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the desktop run sets each width itself")
  for (const [width, count] of [
    [320, 2],
    [375, 3],
    [768, 6],
    [1440, 12],
  ] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/shop?type=hat")
    await expect(marked(page)).toHaveCount(1)
    await expect(tiles(page)).toHaveCount(count + 1)
    await expect(tiles(page).nth(count - 1)).toHaveText("Hat")
    await expect(
      tiles(page)
        .nth(count - 1)
        .getByRole("link")
    ).toHaveAttribute("aria-current", "page")
    await expectNoOverflow(page)
  }

  // The sort order and the page are no filters, so the mark stays. Any other filter takes it.
  await page.goto("/shop?type=saree&sort=price_asc")
  await expect(marked(page)).toHaveText("Saree")
  await expect(marked(page)).toHaveAttribute("href", "/shop?type=saree")
  for (const query of ["type=saree&type=diary", "type=saree&price=under-1000", "craft=kantha"]) {
    await page.goto(`/shop?${query}`)
    await expect(tiles(page).first()).toBeVisible()
    await expect(marked(page)).toHaveCount(0)
  }
})

// On a slow line the browser paints the page while the rail's HTML is still coming. The rest of the
// row is taken away here, as that first paint has it, and the tiles before it must not have moved.
test("a tile stands where it will stay before the rest of the row has arrived", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the desktop run sets each width itself")
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/shop")
    const places = () =>
      tiles(page).evaluateAll((items) =>
        items.slice(0, 2).map((item) => Math.round(item.getBoundingClientRect().x))
      )
    await expect(tiles(page).last()).toHaveText("All types")
    const whole = await places()
    await rail(page)
      .getByRole("list")
      .evaluate((list) => {
        while (list.children.length > 2) list.lastElementChild!.remove()
      })
    await expect(tiles(page)).toHaveCount(2)
    expect(await places(), `at ${width} px`).toEqual(whole)
  }
})

test("the focus ring stands clear of the marked tile's ring, and a long name keeps its words whole", async ({
  page,
}) => {
  await page.goto("/shop?type=hat")
  const hat = marked(page)
  await expect(hat).toHaveCSS("cursor", "pointer")
  await expect(allTypes(page)).toHaveCSS("cursor", "pointer")
  const [tile, square] = [
    (await hat.boundingBox())!,
    (await hat.locator("span").first().boundingBox())!,
  ]
  expect(square.y - tile.y).toBeCloseTo(4, 0)
  expect(square.x - tile.x).toBeGreaterThanOrEqual(4)
  // A word of eleven letters, wider than a phone's item and no wider than its tile.
  const lines = await tiles(page)
    .first()
    .locator("a > span")
    .last()
    .evaluate((words) => {
      words.textContent = "Wallhanging"
      const range = document.createRange()
      range.selectNodeContents(words)
      return range.getClientRects().length
    })
  expect(lines).toBe(1)
})

test("a mark is a ring and a bolder name, which forced colours keep, and it moves no tile", async ({
  page,
}) => {
  await page.goto("/shop")
  const boxes = () =>
    tiles(page).evaluateAll((items) =>
      items.map((item) => {
        const { x, width } = item.getBoundingClientRect()
        return [x, width]
      })
    )
  await page.evaluate(() => document.fonts.ready)
  const atRest = await boxes()
  const first = tiles(page).first().getByRole("link")
  await first.click()
  await expect(first).toHaveAttribute("aria-current", "page")
  expect(await boxes()).toEqual(atRest)

  const square = first.locator("span").first()
  await expect(square).toHaveCSS("border-top-width", "2px")
  await expect(square).toHaveCSS("padding-top", "3px")
  await expect(first.locator("span").last()).toHaveCSS("font-weight", "700")
  await page.emulateMedia({ forcedColors: "active" })
  const [edge, ground] = await square.evaluate((ring) => [
    getComputedStyle(ring).borderTopColor,
    getComputedStyle(document.body).backgroundColor,
  ])
  await expect(square).toHaveCSS("border-top-width", "2px")
  expect(edge).not.toBe(ground)
})

test("All types lists every type from A to Z with no counts, and Escape and Close give the focus back", async ({
  page,
  isMobile,
}) => {
  await page.goto("/shop")
  await expectAccessible(page)
  await allTypes(page).click()
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page).getByRole("heading", { name: "Shop by type" })).toBeVisible()
  // A bottom sheet with its grabber below 768 px, and a dialog from 768 px.
  await expect(sheet(page).locator("[data-slot=sheet-grabber]")).toHaveCount(isMobile ? 1 : 0)
  const types = sheet(page).getByRole("link")
  const names = await types.allTextContents()
  expect(names).toHaveLength(14)
  expect(names).toEqual(names.toSorted((one, other) => one.localeCompare(other, "en-IN")))
  for (const name of names) expect(name).not.toMatch(/\d/)
  // Four across on a phone and seven in the dialog.
  const tops = await types.evaluateAll((links) =>
    links.map((link) => Math.round(link.getBoundingClientRect().top))
  )
  const across = tops.filter((top) => top === tops[0]).length
  expect(across).toBe(isMobile ? 4 : 7)
  // The first square starts on the title's line, and the row's last one ends where the list does.
  const title = (await sheet(page).getByRole("heading", { level: 2 }).boundingBox())!
  const square = (index: number) => types.nth(index).locator("span").first().boundingBox()
  const [first, last] = [(await square(0))!, (await square(across - 1))!]
  const edge = (await sheet(page).boundingBox())!
  expect(Math.abs(first.x - title.x)).toBeLessThan(1)
  expect(Math.abs(edge.x + edge.width - (last.x + last.width) - (title.x - edge.x))).toBeLessThan(1)
  // Its words are paler until it has finished fading in, so the check waits for that.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)))
  await expectAccessible(page)

  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()
  await expect(allTypes(page)).toBeFocused()
  await allTypes(page).click()
  await sheet(page).getByRole("button", { name: "Close" }).click()
  await expect(sheet(page)).toBeHidden()
  await expect(allTypes(page)).toBeFocused()

  // A type leads to the shop's listing of it, and the sheet closes over the page it opened on.
  await allTypes(page).click()
  await sheet(page).getByRole("link", { name: "Teapot" }).click()
  await expect(page).toHaveURL(/\/shop\?type=teapot$/)
  await expect(sheet(page)).toBeHidden()
  await expect(marked(page)).toHaveText("Teapot")
})

/** The photographs of the rail that the browser asks for: its tiles alone are 64 px wide. */
function photographsOf(page: Page): Set<string> {
  const asked = new Set<string>()
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (url.pathname === "/_next/image" && /^(64|128)$/.test(url.searchParams.get("w") ?? ""))
      asked.add(url.searchParams.get("url") ?? "")
  })
  return asked
}

test("a phone asks for the three photographs its row shows, none of them first, and for the sheet's only once it opens", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "a phone's photographs, at two pixels a point or more")
  await page.setViewportSize({ width: 375, height: 812 })
  const asked = photographsOf(page)
  await page.goto("/shop", { waitUntil: "networkidle" })
  expect(asked.size).toBe(3)
  const photos = rail(page).locator("img")
  for (const photo of await photos.all()) {
    await expect(photo).toHaveAttribute("fetchpriority", "low")
  }
  // None is preloaded either: the first card's photograph is the page's largest paint.
  const preloads = await page
    .locator('link[rel="preload"][as="image"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("imagesrcset") ?? ""))
  expect(preloads.filter((addresses) => /w=(64|128)&/.test(addresses))).toEqual([])

  await allTypes(page).click()
  await sheet(page).getByRole("link").last().scrollIntoViewIfNeeded()
  // The three of the row come from the browser's cache: the sheet asks at the same addresses.
  await expect.poll(() => asked.size).toBe(14)
})

for (const [width, count] of [
  [768, 6],
  [1440, 12],
] as const) {
  test(`at ${width} px the browser asks for the ${count} photographs the row shows, and for no hidden tile's`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the desktop run sets each width itself")
    await page.setViewportSize({ width, height: 900 })
    const asked = photographsOf(page)
    await page.goto("/shop", { waitUntil: "networkidle" })
    expect(asked.size).toBe(count)
  })
}

test("nothing moves when a tile's photograph arrives", async ({ page }) => {
  let arrive = () => {}
  const held = new Promise<void>((resolve) => (arrive = resolve))
  await page.route(
    (url) => url.pathname === "/_next/image" && /^(64|128)$/.test(url.searchParams.get("w") ?? ""),
    async (route) => {
      await held
      await route.continue()
    }
  )
  await page.goto("/shop", { waitUntil: "domcontentloaded" })
  await page.evaluate(() => document.fonts.ready)
  const boxes = () =>
    main(page)
      .locator("nav li, h1")
      .evaluateAll((all) =>
        all.map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect()
          return [x, y, width, height]
        })
      )
  await expect(tiles(page).first()).toBeVisible()
  const before = await boxes()
  arrive()
  const photo = tiles(page).first().locator("img")
  await expect
    .poll(() => photo.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  expect(await boxes()).toEqual(before)
})

test("with the text enlarged the row shows fewer types and stays inside a phone's screen, and so does its sheet", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "a phone's widths")
  for (const [width, percent, shown] of [
    [360, 150, 2],
    [360, 200, 2],
    [320, 200, 1],
  ] as const) {
    await page.setViewportSize({ width, height: 740 })
    await page.goto("/shop")
    await enlargeText(page, percent)
    await expect(tiles(page)).toHaveCount(shown)
    await expect(allTypes(page)).toBeVisible()
    // The rail's own tiles: at 200 % the header's icons pass a phone's edge, as they did before it.
    const rights = await tiles(page).evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().right)
    )
    expect(Math.max(...rights)).toBeLessThanOrEqual(width)
  }
  await allTypes(page).click()
  await expect(sheet(page)).toBeVisible()
  expect(
    await sheet(page)
      .getByRole("list")
      .evaluate((list) => list.scrollWidth - list.clientWidth)
  ).toBe(0)
})

test.describe("with the page's scripts off", () => {
  test.use({ javaScriptEnabled: false })

  test("each type is a link that works, and All types, which could open nothing, isn't there", async ({
    page,
  }) => {
    await page.goto("/shop")
    await expect(allTypes(page)).toBeHidden()
    const first = tiles(page).first().getByRole("link")
    const name = await first.innerText()
    await first.click()
    await expect(page).toHaveURL(/\/shop\?type=[a-z-]+$/)
    await expectPageHeading(main(page), "All pieces")
    await expect(marked(page)).toHaveText(name)
  })
})
