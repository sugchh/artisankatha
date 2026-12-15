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
// seeded catalogue the CI stack publishes (03 §10.2), at 1280 and 360 px;
// axe passes and nothing overflows the viewport. The seed's newest batch is
// Kantha's, and no seeded origin is confirmed, so the plate names the craft
// and its day and no place.

async function expectPiece(card: Locator) {
  await expect(card.getByRole("heading", { level: 3 })).toHaveText(/\S/)
  await expect(card.getByRole("link")).toHaveAttribute("href", /^\/products\/[a-z0-9-]+$/)
  await expect(card.getByRole("img")).toHaveAttribute("alt", /\S/)
  await expect(card.getByText(/^₹[\d,]+$/)).toBeVisible()
}

test.skip("slice 46: the home shows the type rail, the plate, Just in, the craft tiles and How the stall works", async ({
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

  // The type rail (05 §7.34): each item type with live pieces, its
  // photograph and its listing, without New in, which the header's
  // navigation leads with (ADR-244); the row scrolls sideways where it does
  // not fit, which the seed's fourteen types do at both widths.
  const rail = main.getByRole("navigation", { name: "Item types" })
  const types = rail.getByRole("link")
  // The rail streams in: its first tile is there before the count is read.
  await expect(types.first()).toHaveAttribute("href", /^\/shop\?type=[a-z-]+$/)
  expect(await types.count()).toBeGreaterThan(2)
  for (const type of await types.all()) {
    await expect(type).toHaveAttribute("href", /^\/shop\?type=[a-z-]+$/)
  }
  const scrolls = await rail.evaluate((element) => element.scrollWidth > element.clientWidth)
  expect(scrolls).toBe(true)

  // The plate (05 §7.43): the home's one aside above the headline, the
  // page's one h1, the lead without the craft the headline names, and "See
  // the new batch" alone, since the seed's Kantha batch is every Kantha
  // piece (ADR-244); the batch's three photographs, each with its alt text,
  // the lead beside the stacked pair at 1280 px and on a phone (ADR-261).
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
  await expect(photos).toHaveCount(3)
  for (const photo of await photos.all()) await expect(photo).toHaveAttribute("alt", /\S/)
  const [lead, first, second] = await Promise.all(
    (await photos.all()).map((photo) => photo.boundingBox())
  )
  expect(lead!.x + lead!.width).toBeLessThan(first!.x)
  expect(Math.abs(first!.x - second!.x)).toBeLessThan(1)
  expect(second!.y).toBeGreaterThan(first!.y + first!.height)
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
  // three show no photograph twice. The type rail chooses last, after every
  // spectacle case is on the page, so its spectacle case alone shows one
  // again; every other type shows a piece of its own.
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
  expect(
    railTiles.filter((tile) => shown.includes(tile.photograph)).map((tile) => tile.label)
  ).toEqual(["Spectacle case"])

  // "How the stall works" (05 §7.44): About's three statements, which every
  // stack shows since the owner confirmed them (ADR-211).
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

// From 640 to 767 px the plate's words stand beside its photographs, each
// centred on the other, and "See the new batch" fits its words; below 640 px
// the photographs follow the words and the button takes the column (ADR-305).
for (const [width, beside] of [
  [639, false],
  [640, true],
  [767, true],
] as const) {
  test(`the plate's words ${beside ? "stand beside" : "come before"} its photographs at ${width} px`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the band's edges are a desktop check")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/")
    const plate = page.getByRole("main").getByRole("region", { name: /^Kantha, unpacked on / })
    const photos = plate.getByRole("img").filter({ visible: true })
    await expect(photos).toHaveCount(3)
    const box = async (locator: Locator) => (await locator.boundingBox())!
    const words = await box(plate.getByRole("heading", { level: 1 }).locator(".."))
    const button = await box(plate.getByRole("link", { name: "See the new batch" }))
    // The lead stands the trio's full height, so its middle is the trio's.
    const lead = await box(photos.first())
    if (beside) {
      expect(words.x + words.width).toBeLessThan(lead.x)
      expect(Math.abs(words.y + words.height / 2 - (lead.y + lead.height / 2))).toBeLessThan(1)
      expect(button.width).toBeLessThan(words.width)
    } else {
      expect(lead.y).toBeGreaterThan(button.y + button.height)
      expect(Math.abs(button.width - words.width)).toBeLessThan(1)
    }
    await expectNoOverflow(page)
  })
}

// From 768 to 1023 px the batch's three photographs stand in one row, each
// 3:4 and each photograph whole in its well, uncropped (ADR-262).
for (const width of [768, 1023]) {
  test(`the plate's three photographs stand whole in one row at ${width} px`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the tablet row is a desktop check")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/")
    const plate = page.getByRole("main").getByRole("region", { name: /^Kantha, unpacked on / })
    const photos = plate.getByRole("img").filter({ visible: true })
    await expect(photos).toHaveCount(3)
    const wells = await Promise.all(
      (await photos.all()).map((photo) =>
        photo.evaluate((image) => {
          const well = image.parentElement!.getBoundingClientRect()
          return {
            y: well.y,
            width: well.width,
            height: well.height,
            fit: getComputedStyle(image).objectFit,
          }
        })
      )
    )
    for (const well of wells) {
      expect(Math.abs(well.y - wells[0]!.y)).toBeLessThan(1)
      expect(Math.abs(well.width - wells[0]!.width)).toBeLessThan(1)
      expect(Math.abs(well.height / well.width - 4 / 3)).toBeLessThan(0.01)
      expect(well.fit).toBe("contain")
    }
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
  // Three on the plate, four in Just in and five tiles.
  expect(shown).toHaveLength(12)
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
