import { expect, test, type Locator } from "@playwright/test"

import {
  CRAFT_LINE,
  expectAccessible,
  expectBrandCard,
  expectCardsPerRow,
  expectNoOverflow,
  expectPageHeading,
} from "./checks"

// The home journey (05 §8.1, boards 4.01, 5.01, 6.01; ADR-148): the type
// rail, the plate on the newest arrival batch, "Just in at the stall", the
// craft tiles and "How the stall works", rendered on the server from the
// seeded catalogue this stack publishes (03 §10.2), at 1280 and 360 px;
// axe passes and nothing overflows the viewport. The seed's newest batch is
// Kantha's, and no seeded origin is confirmed, so the plate names the craft
// and its day and no place.

async function expectPiece(card: Locator) {
  await expect(card.getByRole("heading", { level: 3 })).toHaveText(/\S/)
  await expect(card.getByRole("link")).toHaveAttribute("href", /^\/products\/[a-z0-9-]+$/)
  // The name beside it says what the photograph shows, so its alt is empty (ADR 0083).
  await expect(card.locator("img")).toHaveAttribute("alt", "")
  await expect(card.getByText(/^₹[\d,]+$/)).toBeVisible()
}

test("the home shows Shop by type, the plate, Just in, the craft tiles and How the stall works", async ({
  page,
  isMobile,
}) => {
  await page.goto("/")
  const main = page.getByRole("main")
  const viewport = page.viewportSize()
  if (!viewport) throw new Error("the project sets a viewport")

  // Canonical to itself, as every indexable page is (04 E.9).
  const escapedOrigin = new URL(page.url()).origin.replace(/[.:/]/g, "\\$&")
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    new RegExp(`^${escapedOrigin}/?$`)
  )

  // Shop by type: each item type with pieces for sale, its photograph and its listing. The row
  // never scrolls: the types that fit show, then All types (ADR 0121; its own cases are
  // type-rail.spec.ts).
  const rail = main.getByRole("navigation", { name: "Shop by type" })
  const types = rail.locator('a[href^="/shop?type="]').filter({ visible: true })
  await expect(types.first()).toBeVisible()
  expect(await types.count()).toBeGreaterThan(1)
  await expect(rail.getByRole("button", { name: "All types" })).toBeVisible()
  const scrolls = await rail.evaluate((element) => element.scrollWidth > element.clientWidth)
  expect(scrolls).toBe(false)

  // The plate (05 §7.43): the home's one aside above the headline, the
  // page's one h1, the lead without the craft the headline names, and "See
  // the new batch" alone, since the seed's Kantha batch is every Kantha
  // piece (ADR-244); four of the batch's photographs, and three on a phone,
  // each with its alt text, joined by the maker's thread (ADR 0169).
  await expectPageHeading(main, /^Kantha, unpacked on \d{1,2}\s\p{L}+$/u)
  // The type rail's 56 and 64 px tiles sit in wider items, and its first
  // tile still starts on the column line the headline starts on (ADR-243).
  const firstTile = await types.first().locator("span").first().boundingBox()
  const headline = await main.getByRole("heading", { level: 1 }).boundingBox()
  expect(Math.abs(firstTile!.x - headline!.x)).toBeLessThan(1)
  const plate = main.getByRole("region", { name: /^Kantha, unpacked on / })
  await expect(plate.locator('[lang="hi-Latn"]')).toHaveText("Ek dum fresh!")
  await expect(
    plate.getByText(/^\d+ pieces, from a craft of Birbhum, West Bengal\.$/)
  ).toBeVisible()
  const photos = plate.getByRole("img").filter({ visible: true })
  await expect(photos).toHaveCount(isMobile ? 3 : 4)
  for (const photo of await photos.all()) await expect(photo).toHaveAttribute("alt", /\S/)
  const newBatch = plate.getByRole("link", { name: "See the new batch" })
  await expect(newBatch).toHaveAttribute("href", "/shop?batch=arrived-kantha")
  await expect(plate.getByRole("link")).toHaveCount(1)
  // The action sits in the first screen at 1280 by 800 and at 360 by 740,
  // where the words come before the photographs (ADR-161).
  const action = await newBatch.boundingBox()
  expect(action).not.toBeNull()
  expect(action!.y + action!.height).toBeLessThanOrEqual(viewport.height)

  // "Just in at the stall" (05 §8.1, ADR-243): one row of four at 1280 px,
  // two by two on a phone, and "See everything new"; the section names its
  // pieces as just in, so the cards carry no arrival badge and no craft and
  // district (ADR-244).
  const justIn = main.getByRole("region", { name: "Just in at the stall" })
  const cards = justIn.getByRole("article").filter({ visible: true })
  await expect(cards).toHaveCount(4)
  await expectCardsPerRow(cards, isMobile ? 2 : 4)
  for (const card of await cards.all()) {
    await expectPiece(card)
    await expect(card.getByText(/^Arrived /)).toHaveCount(0)
    await expect(card.getByText(CRAFT_LINE)).toHaveCount(0)
  }
  // The home has no photograph of its own, so its social card is the brand
  // card (ADR-250).
  await expectBrandCard(page)
  const everything = justIn.getByRole("link", { name: "See everything new" })
  await expect(everything.filter({ visible: true })).toHaveCount(1)
  await expect(everything.filter({ visible: true })).toHaveAttribute("href", "/shop")

  // The craft tiles (05 §7.15): every craft with live pieces, each one link
  // with its English name alone (ADR-242), its place and its count, and a
  // photograph.
  const crafts = main.getByRole("region", { name: "Crafts of India" })
  const tiles = crafts.getByRole("listitem")
  expect(await tiles.count()).toBeGreaterThanOrEqual(2)
  // Five across from 1024 px, two on a phone (ADR-258).
  await expectCardsPerRow(tiles, Math.min(isMobile ? 2 : 5, await tiles.count()))
  for (const tile of await tiles.all()) {
    await expect(tile.getByRole("link")).toHaveAttribute("href", /^\/crafts\/[a-z-]+$/)
    // The approved design sets the count on a line of its own (Issue 263).
    await expect(tile.getByText(/, West Bengal\d+ pieces?$/)).toBeVisible()
    await expect(tile.locator("img")).toHaveAttribute("alt", "")
  }
  await expect(crafts.locator('[lang="bn"]')).toHaveCount(0)

  // Each photograph once (ADR-300): the seed holds another listed piece for
  // every place on the plate, in Just in and on the craft tiles, so the
  // three show no photograph twice. Shop by type chooses last, and each of
  // its tiles shows a piece of its own.
  // A photograph by its media address, which Next's optimiser serves it from.
  const photographOf = (src: string) => new URL(src).searchParams.get("url") ?? src
  const photographs = async (scope: Locator) =>
    (
      await scope
        .locator("img")
        .filter({ visible: true })
        .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src))
    ).map(photographOf)
  const shown = (await Promise.all([plate, justIn, crafts].map(photographs))).flat()
  expect(shown.length).toBeGreaterThanOrEqual(3 + 4 + 2)
  expect(new Set(shown).size).toBe(shown.length)
  const railTiles = (
    await types.evaluateAll((links) =>
      links.map((link) => ({
        label: link.textContent?.trim() ?? "",
        src: link.querySelector("img")?.src ?? "",
      }))
    )
  ).map(({ label, src }) => ({ label, photograph: photographOf(src) }))
  expect(new Set(railTiles.map((tile) => tile.photograph)).size).toBe(railTiles.length)

  // "How the stall works" (05 §7.44): the home's own three statements, which
  // every stack shows since the owner confirmed them (ADR-211).
  const stall = main.getByRole("region", { name: "How the stall works" })
  await expect(stall.getByRole("heading", { level: 3 })).toHaveCount(3)
  // The home's band keeps the short photography statement; About says it in full (ADR-247).
  await expect(
    stall.getByText(
      "We take every photograph ourselves, and each one shows the piece it's listed with."
    )
  ).toBeVisible()

  await expectNoOverflow(page)
  await expectAccessible(page)
})

// Two by two below 640 px, two rows of three from 640 px, one row of four
// from 768 px (ADR-243, ADR-263). The old store's row of four began at
// 1024 px, and showed six three across at 768 px (ADR 0073).
for (const [width, shown, perRow] of [
  [639, 4, 2],
  [640, 6, 3],
  [767, 6, 3],
  [768, 4, 4],
  [1024, 4, 4],
  [1440, 4, 4],
] as const) {
  test(`${shown} newest pieces, ${perRow} across, at ${width} px`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the wide rows are a desktop check")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/")
    const justIn = page.getByRole("main").getByRole("region", { name: "Just in at the stall" })
    const cards = justIn.getByRole("article").filter({ visible: true })
    await expect(cards).toHaveCount(shown)
    await expectCardsPerRow(cards, perRow)
    await expectNoOverflow(page)
  })
}

// The maker's thread joins the plate's photographs at the edges of every way they stand (ADR 0169):
// three on a phone, four in a waving row from 640 px, and four beside the words from 1,024 px. Each
// is 4:5, none meets another or the words, and the thread keeps inside the screen and off the words.
for (const [width, shown, beside] of [
  [320, 3, false],
  [639, 3, false],
  [640, 4, false],
  [1023, 4, false],
  [1024, 4, true],
  [1440, 4, true],
] as const) {
  test(`the maker's thread joins ${shown} photographs at 4:5 ${beside ? "beside" : "under"} the plate's words at ${width} px`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the widths are a desktop check")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/")
    const plate = page.getByRole("main").getByRole("region", { name: /^Kantha, unpacked on / })
    const photos = plate.getByRole("img").filter({ visible: true })
    await expect(photos).toHaveCount(shown)
    const boxOf = async (locator: Locator) => (await locator.boundingBox())!
    const boxes = await Promise.all((await photos.all()).map(boxOf))
    const heading = plate.getByRole("heading", { level: 1 })
    const button = await boxOf(plate.getByRole("link", { name: "See the new batch" }))
    const words = [await boxOf(heading), button]
    type Box = (typeof boxes)[number]
    const meet = (one: Box, other: Box) =>
      one.x < other.x + other.width &&
      other.x < one.x + one.width &&
      one.y < other.y + other.height &&
      other.y < one.y + one.height

    for (const [index, box] of boxes.entries()) {
      expect(Math.abs(box.width / box.height - 4 / 5)).toBeLessThan(0.01)
      for (const other of [...boxes.slice(index + 1), ...words])
        expect(meet(box, other)).toBe(false)
      if (beside) expect(box.x).toBeGreaterThan(button.x + button.width)
      else expect(box.y).toBeGreaterThan(button.y + button.height)
    }
    // The button takes the column on a phone, and its words' width from 640 px.
    const column = await boxOf(heading.locator(".."))
    if (width < 640) expect(Math.abs(button.width - column.width)).toBeLessThan(1)
    else expect(button.width).toBeLessThan(column.width - 1)

    // One thread is drawn, and every point of it is on the screen and clear of the words.
    const thread = plate.locator("svg").filter({ visible: true })
    await expect(thread).toHaveCount(1)
    const points = await thread
      .locator("path")
      .first()
      .evaluate((element) => {
        const path = element as SVGPathElement
        const toScreen = path.getScreenCTM()!
        return Array.from({ length: 101 }, (_, step) => {
          const { x, y } = path
            .getPointAtLength((path.getTotalLength() * step) / 100)
            .matrixTransform(toScreen)
          return { x, y, width: 0, height: 0 }
        })
      })
    for (const point of points) {
      expect(point.x).toBeGreaterThan(0)
      expect(point.x).toBeLessThan(width)
      for (const word of words) expect(meet(point, word)).toBe(false)
    }
    // On a laptop the whole of it ends on the first screen.
    if (width === 1440)
      expect(Math.max(...[...boxes, ...points].map((box) => box.y + box.height))).toBeLessThan(900)
    await expectNoOverflow(page)
  })
}

test("See the new batch lists the batch, named on a pill that removes it", async ({ page }) => {
  await page.goto("/")
  await page.getByRole("link", { name: "See the new batch" }).click()
  await expect(page).toHaveURL(/\/shop\?batch=arrived-kantha$/)
  await expectPageHeading(page.getByRole("main"), "All pieces")
  const pill = page.getByRole("link", { name: /^Remove filter: Arrived \d{1,2}\s\p{L}+$/u })
  await expect(pill).toHaveAttribute("href", "/shop")
  const pieces = page.getByRole("main").getByRole("article")
  await expect(pieces.first()).toBeVisible()
  for (const card of await pieces.all()) {
    await expect(card.getByText(/^Kantha, /)).toBeVisible()
  }
  // The store's own lines: the page holds for axe, and the pill leads back to the whole shop.
  await expectAccessible(page)
  await pill.click()
  await expect(page).toHaveURL(/\/shop$/)
})

// The craft tiles two across below 640 px, three across from 640 px in the
// compact look, 20 px apart, until five go across at 1024 px (ADR-264).
for (const [width, perRow] of [
  [639, 2],
  [640, 3],
  [767, 3],
  [1023, 3],
] as const) {
  test(`the craft tiles are ${perRow} across at ${width} px`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the wide rows are a desktop check")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/")
    const tiles = page
      .getByRole("main")
      .getByRole("region", { name: "Crafts of India" })
      .getByRole("listitem")
    // The tiles stream in: the first is there before the count is read.
    await expect(tiles.first()).toBeVisible()
    await expectCardsPerRow(tiles, Math.min(perRow, await tiles.count()))
    if (perRow === 3) {
      const [first, second] = await Promise.all([
        tiles.nth(0).boundingBox(),
        tiles.nth(1).boundingBox(),
      ])
      expect(Math.round(second!.x - (first!.x + first!.width))).toBe(20)
    }
    await expectNoOverflow(page)
  })
}

test("the craft tiles are reachable by keyboard, one stop each", async ({ page, isMobile }) => {
  test.skip(isMobile, "the tab order across the tiles is a desktop check")
  await page.goto("/")
  const tiles = page.getByRole("main").getByRole("region", { name: "Crafts of India" })
  const first = tiles.getByRole("listitem").first().getByRole("link")
  await first.focus()
  await expect(first).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(tiles.getByRole("listitem").nth(1).getByRole("link")).toBeFocused()
})

// The store's own case beside the two old ones: what each tile says and where it leads, and that
// the home shows no photograph twice. The sections choose in order, so a craft's tile passes over
// the photographs the plate and Just in show, and Shop by type over all of theirs (lib/home.ts).
test("the home's craft tiles name each craft, its place and its count, and no photograph shows twice on the page", async ({
  page,
  isMobile,
}) => {
  await page.goto("/")
  const main = page.getByRole("main")
  const crafts = main.getByRole("region", { name: "Crafts of India" })
  const tiles = crafts.getByRole("listitem")
  await expect(crafts.getByRole("heading", { level: 3 })).toHaveText([
    "Kantha",
    "Sabai",
    "Pattachitra",
    "Dokra",
    "Chhau mask making",
  ])
  await expectCardsPerRow(tiles, isMobile ? 2 : 5)
  for (const tile of await tiles.all()) {
    await expect(tile.getByRole("link")).toHaveAttribute("href", /^\/crafts\/[a-z-]+$/)
    await expect(tile.getByRole("paragraph")).toHaveText(
      /^\p{L}[\p{L} ]+, West Bengal\d+ pieces?$/u
    )
    await expect(tile.locator("img")).toHaveAttribute("alt", "")
  }
  await expect(crafts.locator('[lang="bn"]')).toHaveCount(0)

  // By its media address: the optimiser serves one photograph at several widths.
  const photographs = await main
    .locator("img")
    .filter({ visible: true })
    .evaluateAll((images) =>
      images.map((image) => {
        const { src } = image as HTMLImageElement
        return {
          photograph: new URL(src).searchParams.get("url") ?? src,
          type: image.closest("nav") ? image.closest("li")!.textContent : null,
        }
      })
    )
  const shown = photographs.filter(({ type }) => type === null).map((image) => image.photograph)
  // Four on the plate and three on a phone's (ADR 0169), four in Just in and five tiles.
  expect(shown).toHaveLength(isMobile ? 12 : 13)
  expect(new Set(shown).size).toBe(shown.length)
  // Every spectacle case is in a section by the time Shop by type chooses, so its tile shows one
  // again. Every other type has a piece of its own to show.
  const types = photographs.filter(({ type }) => type !== null)
  expect(types.length).toBeGreaterThanOrEqual(3)
  expect(new Set(types.map((image) => image.photograph)).size).toBe(types.length)
  for (const { type, photograph } of types) {
    if (type !== "Spectacle case") expect(shown, type ?? "").not.toContain(photograph)
  }
  await expectNoOverflow(page)
  await expectAccessible(page)

  await crafts.getByRole("link", { name: "Dokra" }).click()
  await expect(page).toHaveURL(/\/crafts\/dokra$/)
})
