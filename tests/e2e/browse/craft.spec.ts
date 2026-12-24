import { expect, test, type Locator, type Page } from "@playwright/test"

import {
  CRAFT_LINE,
  NOT_FOUND_HEADING,
  chooseSort,
  enlargeText,
  expectAccessible,
  expectBrandCard,
  expectCardsPerRow,
  expectNoOverflow,
  expectPhotographCard,
  expectTextInsideBoxes,
  filterSheet,
  filtersButton,
  sortButton,
  waitForStreamedSections,
} from "./checks"

// The craft journey (05 §8.2, §8.3; 04 E.4.4a, E.3, E.7): Crafts of India and a
// craft page from the seeded catalogue this stack publishes. The index draws
// every craft with pieces for sale as a card, each with its English name alone,
// its place, its count and its summary; a craft page opens with its trail, its
// chalk aside, its name with the native-script name beside it, the one page
// that shows one (ADR-242), its summary and figures, then its sourced history,
// then its pieces under their count, the same GET form as /shop scoped to the
// craft, closing with the end panel; a handle with no registry entry answers
// not found; no image credits route or link exists anywhere on these pages; axe
// at 360 and 1280 px, nothing overflowing the viewport.
//
// The old repo's journey, over the owner's decisions of 14 and 15 December 2026
// (Issue 263): the crafts index has no figures above its cards and no disc on a
// phone's card; a craft's page lists and counts only pieces for sale, so the
// sold turtle's case is now the case of the page without it, and the figures
// name no newest batch.

const TURTLE = "/products/dokra-openwork-turtle"

function cards(page: Page): Locator {
  return page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading") })
}

function pieces(page: Page, craft: string): Locator {
  return page.getByRole("main").getByRole("region", { name: new RegExp(`^\\d+ ${craft} pieces?$`) })
}

async function countOf(region: Locator): Promise<number> {
  const heading = await region.getByRole("heading", { level: 2 }).textContent()
  return Number(heading?.match(/^\d+/)?.[0])
}

async function expectCanonical(page: Page, path: string, index: boolean) {
  const origin = new URL(page.url()).origin
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${origin}${path}`)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    index ? /^index, follow$/ : /^noindex, follow$/
  )
}

async function expectNoCreditsLink(page: Page) {
  expect(await page.locator('a[href*="credit" i]').count()).toBe(0)
  expect(await page.getByText(/image credits/i).count()).toBe(0)
}

test("Crafts of India draws each craft with live pieces as a card with its name, place, count and summary", async ({
  page,
  isMobile,
}) => {
  await page.goto("/crafts")
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Crafts of India")
  const breadcrumb = main.getByRole("navigation", { name: "Breadcrumb" })
  await expect(
    breadcrumb.getByRole("link", { name: isMobile ? "Back to Home" : "Home", exact: true })
  ).toHaveAttribute("href", "/")
  await expect(
    main.getByText("Each craft has its own page, with its story and every piece we have of it.")
  ).toBeVisible()

  const crafts = cards(page)
  await expect(crafts.first()).toBeVisible()
  expect(await crafts.count()).toBeGreaterThanOrEqual(2)
  for (const card of await crafts.all()) {
    const name = card.getByRole("heading", { level: 2 })
    await expect(name.getByRole("link")).toHaveAttribute("href", /^\/crafts\/[a-z-]+$/)
    await expect(name.locator("[lang]")).toHaveCount(0)
    // The place names the district the registry records before the state
    // (ADR-103), over the count of pieces that can be bought.
    await expect(card.getByText(/^[\p{L} ]+, West Bengal$/u)).toBeVisible()
    await expect(card.getByText(/^\d+ pieces?$/)).toBeVisible()
  }
  await expect(
    crafts
      .filter({ has: page.getByRole("link", { name: /^Kantha/ }) })
      .getByText("Birbhum, West Bengal")
  ).toBeVisible()
  // Each card counts its own pieces, so the page has no figures of its own.
  await expect(main.getByRole("term")).toHaveCount(0)

  await expectCanonical(page, "/crafts", true)
  // The index has no photograph of its own (ADR-250).
  await expectBrandCard(page)
  await expectNoCreditsLink(page)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

// The canvas "Crafts of India, redesigned" (16 December 2026): each craft a row, its square
// photograph beside its words, 96 px on a phone and 160 px from 1,024 px, in one column on a phone
// and two from 1,024 px.
test("Crafts of India draws each craft as a row, one column on a phone and two from 1024px", async ({
  page,
  isMobile,
}) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/crafts")
  const crafts = cards(page)
  await expect(crafts).toHaveCount(5)
  const boxes = await crafts.evaluateAll((items) =>
    items.map((item) => {
      const photo = item.querySelector("img")!.getBoundingClientRect()
      const name = item.querySelector("h2")!.getBoundingClientRect()
      return {
        top: Math.round(item.getBoundingClientRect().top),
        width: Math.round(photo.width),
        height: Math.round(photo.height),
        beside: name.left >= photo.right,
      }
    })
  )
  const rows = new Map<number, number>()
  for (const { top } of boxes) rows.set(top, (rows.get(top) ?? 0) + 1)
  expect([...rows.values()]).toEqual(isMobile ? [1, 1, 1, 1, 1] : [2, 2, 1])
  const side = isMobile ? 96 : 160
  for (const { width, height, beside } of boxes) {
    expect({ width, height, beside }).toEqual({ width: side, height: side, beside: true })
  }
})

test("a craft page opens with its trail, aside, names, figures and history, then lists its pieces", async ({
  page,
  isMobile,
}) => {
  await page.goto("/crafts")
  const link = cards(page).first().getByRole("heading", { level: 2 }).getByRole("link")
  const href = await link.getAttribute("href")
  const name = (await link.textContent())?.trim()
  expect(href).toMatch(/^\/crafts\/[a-z-]+$/)
  expect(name).toBeTruthy()
  await link.click()
  await expect(page).toHaveURL(new RegExp(`${href}$`))

  const main = page.getByRole("main")
  const title = main.getByRole("heading", { level: 1 })
  // The craft's page alone, once the index Next keeps hidden is out of sight.
  await expect(title).toHaveCount(1)
  await expect(title).toContainText(name!)
  await expect(title.locator("[lang]")).toHaveAttribute("lang", "bn")
  const breadcrumb = main.getByRole("navigation", { name: "Breadcrumb" })
  await expect(
    breadcrumb.getByRole("link", {
      name: isMobile ? "Back to Crafts of India" : "Crafts of India",
    })
  ).toHaveAttribute("href", "/crafts")
  const aside = main.getByText("Aaiye, dekhiye!")
  await expect(aside).toHaveAttribute("lang", "hi-Latn")
  // Its pieces for sale, and its district over its state.
  await expect(main.getByRole("term")).toHaveText([/^pieces? for sale$/, "West Bengal"])
  // Its tiles would lead away from the craft, so the page has no rail (Issue 263).
  await expect(page.getByRole("navigation", { name: "Shop by type" })).toHaveCount(0)

  // The history: an h2 beside the prose from 1024px, an open accordion row on
  // a phone, under one name at every width, where the old phone's row said
  // "History of Kantha" (the owner, 15 December 2026); either way it closes
  // with its sources.
  const about = main.getByRole("region", { name: `About ${name}` })
  if (isMobile) {
    await expect(about.locator("summary")).toHaveText(`About ${name}`)
    await expect(about.locator("details")).toHaveAttribute("open", "")
  } else {
    await expect(about.getByRole("heading", { level: 2 })).toHaveText(`About ${name}`)
    await expect(about.locator("summary")).toBeHidden()
  }
  await expect(about.locator("p").first()).toBeVisible()
  const sources = about.getByRole("region", { name: "Sources" })
  await expect(sources.getByRole("link").first()).toHaveAttribute("href", /^https:\/\//)
  // A craft's file cites several sources, all read on one day, which the
  // list says once above them (ADR-246).
  await expect(sources.getByText(/^All read on \d{1,2}\s\p{L}+ \d{4}\.$/u)).toBeVisible()
  await expect(sources.getByRole("listitem").filter({ hasText: "read on" })).toHaveCount(0)
  // Each source links its title alone, its publisher plain after it (ADR-247).
  for (const item of await sources.getByRole("listitem").all()) {
    const title = (await item.getByRole("link").textContent())?.trim() ?? ""
    const text = (await item.textContent())?.trim() ?? ""
    expect(title).not.toBe("")
    expect(text.startsWith(`${title}, `), `${text} links ${title} alone`).toBe(true)
    expect(text).toMatch(/\.$/)
  }
  // No photograph is supplied yet, so no figure and no caption render.
  await expect(main.locator("figure")).toHaveCount(0)

  const listing = pieces(page, name!)
  const count = await countOf(listing)
  expect(count).toBeGreaterThan(0)
  await expect(main.getByRole("definition").first()).toHaveText(String(count))
  const form = listing.locator("form")
  // It lands on the pieces, past the opening and the history.
  await expect(form).toHaveAttribute("action", `${href}#pieces`)
  await expect(form).not.toHaveAttribute("method", /post/i)
  const items = form.getByRole("article")
  await expect(items).toHaveCount(Math.min(count, 24))
  // Five across at 1280 px (ADR 0176) and two on a phone (ADR-243).
  await expectCardsPerRow(items, Math.min(count, isMobile ? 2 : 5))
  await expect(items.first().getByRole("heading", { level: 3 })).toHaveText(/\S/)
  await expect(items.first().getByRole("link")).toHaveAttribute("href", /^\/products\/[a-z0-9-]+$/)
  // The page names its craft, so its cards leave the craft and district out (ADR-244).
  await expect(items.getByText(CRAFT_LINE)).toHaveCount(0)
  // The craft is the scope, so the panel, where it shows, offers no craft facet.
  expect(await form.locator('input[name="craft"]').count()).toBe(0)
  await expect(sortButton(main)).toHaveAccessibleName("Sort: Newest")

  await expectCanonical(page, href!, true)
  await expectNoCreditsLink(page)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("the Dokra page leaves out the sold turtle, counts as the index counts, and closes with the other crafts", async ({
  page,
}) => {
  await page.goto("/crafts")
  const indexCount = Number(
    (
      await cards(page)
        .filter({ has: page.getByRole("link", { name: /^Dokra/ }) })
        .getByText(/^\d+ pieces?$/)
        .textContent()
    )?.match(/\d+/)?.[0]
  )

  for (const path of ["/crafts/dokra", "/crafts/dokra?sort=price_asc"]) {
    await page.goto(path)
    const listing = pieces(page, "Dokra")
    const count = await countOf(listing)
    const items = listing.getByRole("article")
    await expect(items).toHaveCount(count)
    expect(count).toBe(indexCount)
    // The turtle has found a home, so it is on no page of pieces for sale.
    await expect(page.locator(`main a[href="${TURTLE}"]`)).toHaveCount(0)
    await expect(items.locator('[data-slot="badge"]', { hasText: "Sold out" })).toHaveCount(0)
    await expect(page.getByRole("main").getByRole("definition").first()).toHaveText(String(count))
  }

  const end = page.getByRole("main").getByText("That's every Dokra piece in the stall")
  await expect(end).toBeVisible()
  await expect(page.getByRole("main").getByText(/^\d+ more crafts?: .*Kantha/)).toBeVisible()
  await expect(
    page.getByRole("main").getByRole("link", { name: "See all crafts" })
  ).toHaveAttribute("href", "/crafts")
  // Its first source as the board writes it: the title alone a link (ADR-247).
  const sources = page.getByRole("main").getByRole("region", { name: "Sources" })
  await expect(sources.getByRole("link", { name: "Handicrafts", exact: true })).toHaveAttribute(
    "href",
    "https://bankura.gov.in/handicrafts/"
  )
  await expect(sources.getByRole("listitem").first()).toHaveText(
    "Handicrafts, Bankura District Administration, Government of West Bengal."
  )
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("a craft page's filters and pages are the craft's own URLs, and its end panel counts what they leave out", async ({
  page,
}) => {
  await page.goto("/crafts/kantha")
  const main = page.getByRole("main")
  const listing = pieces(page, "Kantha")
  const total = await countOf(listing)
  // With no hero photograph in its file, the craft's social card is its
  // newest listed piece's first photograph, the listing's first.
  await expectPhotographCard(page, listing.getByRole("article").first().locator("img"), /\S/)
  // No free-delivery note: the announcement bar says it (ADR-244).
  await expect(listing.getByText(/^Free delivery/)).toHaveCount(0)
  await chooseSort(page, "Price, high to low")
  // The sort lands on the pieces, past the opening and the history.
  await expect(page).toHaveURL(/\/crafts\/kantha\?(?=.*sort=price_desc).*#pieces$/)
  await expect(listing.getByRole("heading", { level: 2 })).toBeInViewport()
  const prices = (
    await listing
      .getByRole("article")
      .getByText(/^₹[\d,]+$/)
      .allTextContents()
  ).map((text) => Number(text.replace(/[₹,]/g, "")))
  expect(prices.length).toBeGreaterThan(0)
  expect(prices).toEqual([...prices].sort((a, b) => b - a))
  await expectCanonical(page, "/crafts/kantha", false)

  // A craft in the URL neither widens the page (the count stays the craft's
  // own) nor reads back as a chip.
  await page.goto("/crafts/kantha?craft=dokra")
  await waitForStreamedSections(page)
  await expect(main.getByRole("list", { name: "Applied filters" })).toHaveCount(0)
  expect(await countOf(pieces(page, "Kantha"))).toBe(total)

  // One item type of the craft's, its diaries (board 4.04): the count names
  // the type alone, the page naming the craft (05 §8.3), and the end panel
  // names it too, says how many of the craft's pieces wait outside it and
  // leads to them all.
  await page.goto("/crafts/kantha?type=diary")
  const diaries = main.getByRole("region", { name: /^\d+ diar(?:y|ies)$/ })
  const shown = await countOf(diaries)
  expect(shown).toBeLessThan(total)
  await expect(diaries.getByRole("heading", { level: 2 })).toHaveText(
    `${shown} ${shown === 1 ? "diary" : "diaries"}`
  )
  // One page of them, each counted.
  await expect(diaries.getByRole("article")).toHaveCount(shown)
  await expect(main.getByText("That's every diary that matches")).toBeVisible()
  await expect(main.getByText(`${total - shown} more Kantha`)).toBeVisible()
  await expect(main.getByRole("link", { name: `See all ${total} Kantha pieces` })).toHaveAttribute(
    "href",
    "/crafts/kantha#pieces"
  )
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("a handle with no registry entry is not found, and no image credits route exists", async ({
  page,
}) => {
  await page.goto("/crafts/no-such-craft")
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(NOT_FOUND_HEADING)
  const robots = page.locator('meta[name="robots"]')
  expect(await robots.count()).toBeGreaterThan(0)
  for (const tag of await robots.all()) await expect(tag).toHaveAttribute("content", /noindex/)
  // An alias is not a handle: the registry's spelling is the one URL. Nor is
  // "credits": under /crafts it is one more unknown handle.
  for (const path of ["/crafts/katha", "/crafts/credits"]) {
    await page.goto(path)
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(NOT_FOUND_HEADING)
  }

  for (const path of ["/credits", "/image-credits", "/photo-credits"]) {
    const response = await page.request.get(path)
    expect(response.status(), path).toBe(404)
  }
})

// The store's own: the filter sheet counts within the craft, with no Craft group, and Show pieces
// leaves the shopper at the pieces and not at the page's top.
test("a craft page's filter sheet counts within the craft, and Show pieces stays at its pieces", async ({
  page,
}) => {
  await page.goto("/crafts/kantha")
  const main = page.getByRole("main")
  const total = await countOf(pieces(page, "Kantha"))
  await filtersButton(main).click()
  const sheet = filterSheet(page)
  await expect(sheet.getByText(`Kantha, ${total} pieces`)).toBeVisible()
  await expect(sheet.locator("legend")).toHaveText(["Item type", "Price"])
  await sheet.getByRole("checkbox", { name: /^Diary\b/ }).check()
  const show = sheet.getByRole("button", { name: /^Show \d+ diaries$/ })
  await expect(show).toBeVisible()
  const diaries = Number((await show.textContent())?.match(/\d+/)?.[0])
  await show.click()
  await expect(page).toHaveURL(/\/crafts\/kantha\?type=diary#pieces$/)
  const heading = main.getByRole("heading", { level: 2, name: `${diaries} diaries` })
  await expect(heading).toBeInViewport()
})

// The store's own: a phone folds the story away, and a screen that grows to 1024px, where nothing
// could open it again, shows it whole whatever the phone left.
test("the story folds on a phone, and shows whole from 1024px even when the phone folded it", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the row is the phone's")
  await page.goto("/crafts/kantha")
  const story = page.getByRole("main").getByRole("region", { name: "About Kantha" })
  const words = story.getByText(/echo quilting/)
  await expect(words).toBeVisible()
  await story.locator("summary").click()
  await expect(words).toBeHidden()
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(story.locator("summary")).toBeHidden()
  await expect(words).toBeVisible()
})

// The store's own (DESIGN.md, a craft's page): from 1,024 px the words stay in view while the story
// beside them scrolls, as a piece's buy column does, but not on a screen too short to hold them.
test("from 1,024 px a craft's words stay in view while its story scrolls", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the story is beside the words from 1024 px")
  const words = page.getByRole("main").getByText("Aaiye, dekhiye!")
  const top = async () => (await words.boundingBox())!.y
  for (const [width, height, stays] of [
    [1024, 768, true],
    [1440, 900, true],
    [1440, 300, false],
    [768, 900, false],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto("/crafts/kantha")
    await expect(words).toBeVisible()
    const start = await top()
    const down = Math.round(start) + 200
    await page.evaluate((y) => window.scrollTo(0, y), down)
    // Held 24 px under the header's 69 px row, or gone with the page.
    await expect.poll(top).toBeCloseTo(stays ? 93 : start - down, 0)
  }
})

// The store's own (the owner, 15 December 2026): the count leads to the pieces, a long way down a
// phone under the story. It looks like a link there, and from 1,024 px only under the pointer.
test("the figure of pieces for sale leads to the pieces", async ({ page, isMobile }) => {
  await page.goto("/crafts/kantha?type=saree")
  const figure = page.getByRole("main").getByRole("link", { name: /^\d+ pieces for sale$/ })
  const label = page.getByRole("main").getByRole("term").first()
  for (const part of [figure, label]) {
    await expect(part).toHaveCSS("text-decoration-line", isMobile ? "underline" : "none")
  }
  if (!isMobile) {
    // The link's target lies over the label too, so a pointer there underlines both lines.
    await label.hover({ force: true })
    for (const part of [figure, label]) {
      await expect(part).toHaveCSS("text-decoration-line", "underline")
    }
  }
  await figure.click()
  await expect(page).toHaveURL(/\/crafts\/kantha\?type=saree#pieces$/)
  await expect(page.locator("#pieces").getByRole("heading", { level: 2 })).toBeInViewport()
})

// The store's own (DESIGN.md, Piece card): on a craft's page the cards leave the craft and district
// out, so a card with no badge has no first line, and its name sits 12 px under its photograph. In a
// row where another card has a line the names keep one line, so the case reads the other rows.
test("a card with no first line has its name 12 px under its photograph, and the count stands over the buttons", async ({
  page,
  isMobile,
}) => {
  for (const width of isMobile ? [360, 375] : [768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/crafts/dokra")
    const listed = page.getByRole("main").getByRole("article")
    await expect(listed.first()).toBeVisible()
    const gaps = await listed.evaluateAll((articles) => {
      const box = (element: Element) => element.getBoundingClientRect()
      const lined = articles.filter((card) => card.querySelector("div > p"))
      return articles
        .filter((card) => !lined.some((other) => Math.abs(box(other).top - box(card).top) < 1))
        .map((card) => box(card.querySelector("h3")!).top - box(card.firstElementChild!).bottom)
    })
    expect(gaps.length).toBeGreaterThan(0)
    for (const gap of gaps) expect(gap).toBeCloseTo(12, 0)

    // The count heads the section, so below 1,440 px it comes before Filters and Sort (ADR 0062).
    await page.goto("/crafts/kantha")
    const count = (await pieces(page, "Kantha").getByRole("heading", { level: 2 }).boundingBox())!
    const sort = (await sortButton(page.getByRole("main")).boundingBox())!
    if (width < 1440) expect(sort.y).toBeGreaterThanOrEqual(count.y + count.height)
    else expect(Math.abs(count.y + count.height / 2 - (sort.y + sort.height / 2))).toBeLessThan(4)
  }
})

// The store's own (Issue 263): at twice the text's size nothing pushes either page wider than a
// phone's screen, and no word runs out of its box.
test("at twice the text's size the crafts and a craft's page stay within a phone's screen", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the narrow screen is the phone's")
  for (const path of ["/crafts", "/crafts/pattachitra", "/crafts/chhau-mask-making"]) {
    await page.goto(path)
    await enlargeText(page, 200)
    await expectNoOverflow(page)
    await expectTextInsideBoxes(page)
  }
})
