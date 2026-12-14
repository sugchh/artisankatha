import { expect, test, type Locator, type Page } from "@playwright/test"

import {
  NOT_FOUND_HEADING,
  chooseSort,
  enlargeText,
  expectAccessible,
  expectBrandCard,
  expectCardsPerRow,
  expectNoOverflow,
  expectTextInsideBoxes,
  filterSheet,
  filtersButton,
  sortButton,
  sortChoice,
} from "./checks"

// The listing journey (04 T4.3, E.4.2, E.9, E.7): /shop and a category from
// the seeded catalogue the CI stack publishes, browsed through Caddy. The
// header with its count, the filters where the listing has twelve or more
// pieces (the filter sheet below 1440px, the facet panel from it), filters
// and sort as one GET form, numbered pagination as real links, the canonical
// and robots rule on every facet URL, and axe at 360 and 1280 px with
// nothing overflowing the viewport.

const PRICE = /^₹[\d,]+$/

function cards(page: Page): Locator {
  return page.getByRole("main").locator("form").getByRole("article")
}

// The toolbar's count is the page's one status region (05 §7.26).
async function pieceCount(page: Page): Promise<number> {
  const text = await page.getByRole("main").getByRole("status").textContent()
  return Number(text?.match(/\d+/)?.[0])
}

// The cards' prices in the page's order, as numbers.
async function prices(page: Page): Promise<number[]> {
  const texts = await cards(page).getByText(PRICE).allTextContents()
  expect(texts.length).toBeGreaterThan(0)
  return texts.map((text) => Number(text.replace(/[₹,]/g, "")))
}

// The number a row or a button states: "Diary 9 pieces", "Show 9 diaries".
async function numberIn(locator: Locator): Promise<number> {
  return Number((await locator.textContent())?.match(/\d+/)?.[0])
}

async function expectCanonical(page: Page, path: string, index: boolean) {
  const origin = new URL(page.url()).origin
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${origin}${path}`)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    index ? /^index, follow$/ : /^noindex, follow$/
  )
}

test.skip("slice 4: the shop lists the catalogue with its count, its facets and its pages", async ({
  page,
  isMobile,
}) => {
  await page.goto("/shop")
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("All pieces")
  const breadcrumb = main.getByRole("navigation", { name: "Breadcrumb" })
  await expect(
    breadcrumb.getByRole("link", { name: isMobile ? "Back to Home" : "Home", exact: true })
  ).toHaveAttribute("href", "/")

  const total = await pieceCount(page)
  expect(total).toBeGreaterThanOrEqual(12)
  await expect(cards(page)).toHaveCount(Math.min(total, 24))
  // Four across at 1280 px, the sheets' width, and two on a phone (ADR-243).
  await expectCardsPerRow(cards(page), isMobile ? 2 : 4)
  const first = cards(page).first()
  await expect(first.getByRole("heading", { level: 2 })).toHaveText(/\S/)
  await expect(first.getByRole("link")).toHaveAttribute("href", /^\/products\/[a-z0-9-]+$/)
  await expect(first.getByRole("img")).toHaveAttribute("alt", /\S/)
  await expect(first.getByText(PRICE)).toBeVisible()
  // The shop has no photograph of its own, so its social card is the brand
  // card (ADR-250).
  await expectBrandCard(page)

  // Below 1440px the filters are the Filters pill beside Sort, which opens
  // the filter sheet; the facet panel's boxes stay in the GET form, hidden
  // (05 §7.26, ADR-150).
  const form = main.locator("form")
  await expect(form).toHaveAttribute("action", "/shop")
  await expect(form).not.toHaveAttribute("method", /post/i)
  await expect(filtersButton(main)).toHaveAccessibleName("Filters")
  await expect(filtersButton(main)).toHaveAttribute("aria-haspopup", "dialog")
  await expect(page.locator("[data-facet-panel]")).toBeHidden()
  expect(await form.locator('input[name="craft"]').count()).toBeGreaterThanOrEqual(2)
  await expect(sortButton(main)).toHaveAccessibleName("Sort: Newest")
  // No free-delivery note: the announcement bar says it (ADR-244).
  await expect(main.getByText(/^Free delivery/)).toHaveCount(0)

  // Numbered pagination as real links, the count on the page never the whole catalogue.
  if (total > 24) {
    const pagination = main.getByRole("navigation", { name: "Pagination" })
    if (isMobile) {
      // A phone's "Page 1 of 3" over one full-width "Next page" (05 §7.25).
      await expect(pagination.getByText(/^Page 1 of \d+$/)).toBeVisible()
      await expect(pagination.getByRole("link", { name: "Next page" })).toHaveAttribute(
        "href",
        "/shop?page=2"
      )
      await expect(pagination.getByRole("link", { name: /^Previous/ })).toHaveCount(0)
    } else {
      await expect(pagination.locator('[aria-current="page"]')).toHaveText("1")
      await expect(pagination.getByRole("link", { name: "Page 2" })).toHaveAttribute(
        "href",
        "/shop?page=2"
      )
      await expect(pagination.getByRole("link", { name: "Next", exact: true })).toHaveAttribute(
        "href",
        "/shop?page=2"
      )
      // Page 1's Previous is drawn unavailable, with nowhere to go.
      const previous = pagination.getByRole("link", { name: "Previous", exact: true })
      await expect(previous).toHaveAttribute("aria-disabled", "true")
      await expect(previous).not.toHaveAttribute("href")
    }
  }

  await expectCanonical(page, "/shop", true)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test.skip("slice 4: a filter and a sort are one GET form, and every state is a URL", async ({
  page,
}) => {
  await page.goto("/shop")
  const main = page.getByRole("main")
  const before = await pieceCount(page)

  // Choose the first craft in the filter sheet and apply it: the URL carries
  // it, the chip records it, the count is the craft's own, and the page is
  // not for the index.
  await filtersButton(main).click()
  const sheet = filterSheet(page)
  const box = sheet.getByRole("group", { name: "Craft" }).getByRole("checkbox").first()
  const label = (await box.locator("xpath=ancestor::label[1]").textContent())
    ?.match(/^\D+/)?.[0]
    ?.trim()
  const key = await page
    .locator(`[data-facet-panel] input[name="craft"]`)
    .first()
    .getAttribute("value")
  await box.check()
  await sheet.getByRole("button", { name: /^Show \d+ pieces?$/ }).click()
  await expect(page).toHaveURL(new RegExp(`/shop\\?(?=.*craft=${key})`))
  const chips = main.getByRole("list", { name: "Applied filters" })
  const chip = chips.getByRole("link", { name: `Remove filter: ${label}` })
  await expect(chip).toHaveAttribute("href", "/shop")
  await expect(chips.getByRole("link", { name: "Clear all filters" })).toHaveAttribute(
    "href",
    "/shop"
  )
  const filtered = await pieceCount(page)
  expect(filtered).toBeLessThanOrEqual(before)
  expect(filtered).toBeGreaterThan(0)
  await expectCanonical(page, "/shop", false)

  // Sort by price, low to high, keeping the filter: the prices on the page
  // never decrease.
  await chooseSort(page, "Price, low to high")
  await expect(page).toHaveURL(new RegExp(`/shop\\?(?=.*craft=${key})(?=.*sort=price_asc)`))
  const ascending = await prices(page)
  expect(ascending).toEqual([...ascending].sort((a, b) => a - b))

  // The chip removes its filter, keeps the sort and returns to the first page.
  await chip.click()
  await expect(page).toHaveURL(/\/shop\?sort=price_asc$/)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

// The filter sheet (05 §7.26, §7.37; ADR-150), at 1280 and at 360: its
// button counts the would-be result as the shopper chooses, from the
// storefront's count route; a choice that matches nothing reads "No pieces
// match" and applies nothing; once applied, the toolbar counts exactly what
// the button stated. In the seeded Home and living every diary is under
// ₹1,000 (board 3.11 draws the same). Until the crafts come (slice 41) the
// sheet has no Craft group, and until each item type has its plural the
// button counts pieces, "Show 9 pieces", where the old one names the type,
// "Show 9 diaries" (ADR 0065).
test("the filter sheet counts what it will show, and the listing shows that many once applied", async ({
  page,
}) => {
  await page.goto("/shop/home-and-living")
  const main = page.getByRole("main")
  const all = await pieceCount(page)
  const filters = filtersButton(main)
  await filters.click()
  const sheet = filterSheet(page)
  await expect(sheet.getByText(`Home and living, ${all} pieces`)).toBeVisible()
  await expect(sheet.getByRole("button", { name: `Show ${all} pieces` })).toBeVisible()
  await expect(sheet.getByRole("button", { name: "Clear all filters" })).toHaveCount(0)
  // The groups in the panel's order.
  await expect(sheet.locator("legend")).toHaveText(["Item type", "Price"])

  await sheet.getByRole("checkbox", { name: /^Diary\b/ }).check()
  // The status speaks once the count has come, and the button says the same.
  const status = sheet.getByRole("status")
  await expect(status).toHaveText(/^Show \d+ pieces$/)
  const diaries = await numberIn(status)
  expect(diaries).toBeGreaterThan(1)
  expect(diaries).toBeLessThan(all)
  await expect(sheet.getByRole("button", { name: `Show ${diaries} pieces` })).toBeVisible()

  const band = sheet.getByRole("checkbox", { name: /^₹1,000 to ₹2,999\b/ })
  await band.check()
  const none = sheet.getByRole("button", { name: "No pieces match" })
  await expect(none).toHaveAttribute("aria-disabled", "true")
  // A press does nothing (an aria-disabled button stays focusable).
  await none.focus()
  await page.keyboard.press("Enter")
  await expect(sheet).toBeVisible()
  await expect(page).toHaveURL(/\/shop\/home-and-living$/)
  await band.uncheck()
  await expect(status).toHaveText(`Show ${diaries} pieces`)
  await expectAccessible(page)

  await sheet.getByRole("button", { name: `Show ${diaries} pieces` }).click()
  await expect(page).toHaveURL(/\/shop\/home-and-living\?type=diary$/)
  await expect(sheet).toHaveCount(0)
  await expect(filters).toBeFocused()
  await expect(main.getByRole("status")).toHaveText(new RegExp(`^${diaries} pieces`))
  await expect(filters).toHaveAccessibleName("Filters, 1 applied")

  // Under the diary, the bands with none stay, disabled at zero.
  await filters.click()
  const prices = sheet.getByRole("group", { name: "Price" })
  const disabled = prices.getByRole("checkbox", { disabled: true })
  expect(await disabled.count()).toBeGreaterThan(0)
  await expect(disabled.first().locator("xpath=ancestor::label[1]")).toHaveText(/0 pieces$/)
  // The line still names every piece of the category, whatever the address filters.
  await expect(sheet.getByText(`Home and living, ${all} pieces`)).toBeVisible()
  // "Clear all filters" clears the sheet's choices and counts the whole category again.
  await sheet.getByRole("button", { name: "Clear all filters" }).click()
  await expect(sheet.getByRole("button", { name: `Show ${all} pieces` })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(filters).toBeFocused()
  await expect(page).toHaveURL(/\/shop\/home-and-living\?type=diary$/)
  await expectNoOverflow(page)
})

// Two across below 640 px and three from 640 px, a 20 px gutter between
// them, the rows 28 px apart until 768 px (ADR-263).
for (const [width, perRow, gutter, rowGap] of [
  [639, 2, 12, 24],
  [640, 3, 20, 28],
  [767, 3, 20, 28],
] as const) {
  test(`the shop is ${perRow} across at ${width} px`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the large phone's step is a desktop check")
    await page.setViewportSize({ width, height: 1024 })
    await page.goto("/shop")
    await expectCardsPerRow(cards(page), perRow)
    const [first, second, below] = await Promise.all(
      [0, 1, perRow].map((index) => cards(page).nth(index).boundingBox())
    )
    expect(Math.round(second!.x - (first!.x + first!.width))).toBe(gutter)
    expect(Math.round(below!.y - (first!.y + first!.height))).toBe(rowGap)
    await expectNoOverflow(page)
  })
}

test("at 768px the filter sheet opens and closes", async ({ page, isMobile }) => {
  test.skip(isMobile, "the tablet check runs once, in the desktop project (ADR-137)")
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto("/shop")
  const filters = filtersButton(page.getByRole("main"))
  await filters.click()
  const sheet = filterSheet(page)
  await expect(sheet).toBeVisible()
  await sheet.getByRole("button", { name: "Close filters" }).click()
  await expect(sheet).toHaveCount(0)
  await expect(filters).toBeFocused()
  await filters.click()
  await expect(sheet).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expectNoOverflow(page)
})

// From 1440px the facet panel stands beside the grid (05 §4.7, §7.26): the
// groups with their counts, six values then "Show N more", a ticked box
// applying at once with no "Show pieces" once the page's scripts run, focus
// back on the box, and the values with no pieces under the filter disabled.
// The old case's craft lines wait for the crafts in the next case, whole: the price group stands
// in for the craft group's disabled box. Two lines of lesson 58's own case join it, and the case
// of lesson 58 gives way to this one (ADR 0066).
test("from 1440px the facet panel applies a ticked box at once", async ({ page, isMobile }) => {
  test.skip(isMobile, "the panel is the wide screen's layout (05 §4.7)")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/shop")
  const main = page.getByRole("main")
  const panel = page.locator("[data-facet-panel]")
  await expect(panel).toBeVisible()
  await expect(filtersButton(main)).toBeHidden()
  await expect(panel.getByRole("button", { name: "Show pieces" })).toBeHidden()
  await expect(panel.locator("legend")).toHaveText(["Item type", "Price"])
  const types = panel.getByRole("group", { name: "Item type" })
  await expect(types.getByText(/^Show \d+ more$/)).toBeVisible()
  // Lesson 58's lines: the eight behind "Show 8 more" are fields of the form, but out of sight
  // and out of the accessibility tree until the group opens.
  await expect(types.locator('input[name="type"]')).toHaveCount(14)
  await expect(types.getByRole("checkbox")).toHaveCount(6)
  const sidebar = await panel.boundingBox()
  const card = await main.getByRole("article").first().boundingBox()
  expect(sidebar && card && sidebar.x + sidebar.width <= card.x).toBe(true)
  // Four across beside the panel too, never five (ADR-243).
  await expectCardsPerRow(main.getByRole("article"), 4)

  const box = panel.getByRole("checkbox", { name: /^Diary\b/ })
  const diaries = await numberIn(box.locator("xpath=ancestor::label[1]"))
  await box.check()
  await expect(page).toHaveURL(/\/shop\?(?=.*type=diary)/)
  expect(await pieceCount(page)).toBe(diaries)
  await expect(panel.getByRole("checkbox", { name: /^Diary\b/ })).toBeChecked()
  await expect(panel.getByRole("checkbox", { name: /^Diary\b/ })).toBeFocused()
  // Every diary on the seed costs under ₹1,000, so the other three bands are disabled.
  const disabled = panel.getByRole("group", { name: "Price" }).getByRole("checkbox", {
    disabled: true,
  })
  expect(await disabled.count()).toBeGreaterThan(0)

  // A value behind "Show N more": the group stays open, and focus on the
  // box, through its tick and its untick.
  await types.getByText(/^Show \d+ more$/).click()
  const more = types.locator("details")
  const value = await more.getByRole("checkbox").first().getAttribute("value")
  const hidden = () => panel.locator(`input[name="type"][value="${value}"]`)
  await hidden().check()
  await expect(page).toHaveURL(new RegExp(`type=${value}`))
  await expect(hidden()).toBeFocused()
  await hidden().uncheck()
  await expect(page).not.toHaveURL(new RegExp(`type=${value}`))
  await expect(hidden()).toBeFocused()
  await expect(more).toHaveAttribute("open", "")
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test.skip("slice 41: from 1440px the facet panel's craft group disables a craft with no pieces under the filter", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the panel is the wide screen's layout (05 §4.7)")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/shop?type=diary")
  const panel = page.locator("[data-facet-panel]")
  await expect(panel.locator("legend")).toHaveText(["Item type", "Craft", "Price"])
  const disabled = panel.getByRole("group", { name: "Craft" }).getByRole("checkbox", {
    disabled: true,
  })
  expect(await disabled.count()).toBeGreaterThan(0)
})

// The store's own (ADR 0066): a tick by keyboard applies at once too, and the page stays where it
// stood, so the box stays under the shopper's eyes with the focus on it. The router would scroll to
// the top on its own. The shop's 73 pieces make a page long enough to scroll.
test("from 1440px a tick in the panel keeps the page where it stood, by keyboard too", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the panel is the wide screen's layout")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/shop")
  const panel = page.getByRole("main").getByRole("search", { name: "Filters" })
  await expect(panel.getByRole("button", { name: "Show pieces" })).toBeHidden()
  const band = panel.getByRole("checkbox", { name: /^Under ₹1,000 \d+ pieces$/ })
  await band.focus()
  await page.evaluate(() => window.scrollTo(0, 240))
  const stood = await page.evaluate(() => window.scrollY)
  expect(stood).toBe(240)
  await page.keyboard.press("Space")
  await expect(page).toHaveURL(/\/shop\?price=under-1000$/)
  await expect(band).toBeChecked()
  await expect(band).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBe(stood)
})

// Sort (05 §7.26, ADR-150, ADR-163): one pick reorders the listing. Below
// 1440px, at 1280 and at 360, the pill opens the sort sheet; the order
// applies the moment it is chosen, the sheet closes, focus is back on the
// pill, which names the new order, and the order is in the address.
test("a sort reorders the listing the moment it is chosen", async ({ page }) => {
  await page.goto("/shop/home-and-living")
  const main = page.getByRole("main")
  const sort = sortButton(main)
  await expect(sort).toHaveAccessibleName("Sort: Newest")
  await expect(sort).toHaveAttribute("aria-haspopup", "dialog")
  await sort.click()
  const sheet = page.getByRole("dialog", { name: "Sort" })
  await expect(sheet.getByRole("button", { name: "Newest" })).toHaveAttribute(
    "aria-pressed",
    "true"
  )
  await expect(sheet.getByRole("button", { name: "Newest" })).toBeFocused()
  await expectAccessible(page)
  await sortChoice(page, "Price, high to low").click()
  await expect(page).toHaveURL(/\/shop\/home-and-living\?sort=price_desc$/)
  await expect(sheet).toHaveCount(0)
  await expect(sort).toHaveAccessibleName("Sort: Price, high to low")
  await expect(sort).toBeFocused()
  await expect(sort).toHaveAttribute("aria-expanded", "false")
  const descending = await prices(page)
  expect(descending).toEqual([...descending].sort((a, b) => b - a))

  // Escape closes the sheet with nothing changed, and focus goes back too.
  await sort.click()
  await expect(sheet).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(sort).toBeFocused()
  await expect(page).toHaveURL(/\/shop\/home-and-living\?sort=price_desc$/)
  await expectNoOverflow(page)
})

test("from 1440px Sort is a menu under its pill, by pointer and by keyboard", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the menu is the wide screen's form (05 §7.26)")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/shop/home-and-living")
  const main = page.getByRole("main")
  const sort = sortButton(main)
  await expect(sort).toHaveAttribute("aria-haspopup", "menu")
  await sort.click()
  const menu = page.getByRole("menu", { name: "Sort by" })
  await expect(menu.getByRole("menuitemradio", { name: "Newest" })).toHaveAttribute(
    "aria-checked",
    "true"
  )
  await expectAccessible(page)
  await sortChoice(page, "Price, low to high").click()
  await expect(page).toHaveURL(/\/shop\/home-and-living\?sort=price_asc$/)
  await expect(menu).toHaveCount(0)
  await expect(sort).toBeFocused()
  const ascending = await prices(page)
  expect(ascending).toEqual([...ascending].sort((a, b) => a - b))

  // The keyboard opens the menu on the chosen order; the next one is an arrow away.
  await page.keyboard.press("Enter")
  await expect(menu.getByRole("menuitemradio", { name: "Price, low to high" })).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/shop\/home-and-living\?sort=price_desc$/)
  await expect(sort).toBeFocused()
  await expect(sort).toHaveAccessibleName("Sort: Price, high to low")
  await expectNoOverflow(page)
})

// The store's own case for the menu (ADR 0059). Base UI moves the focus out of a menu only through
// its own trigger, so the pill closes the menu on Tab. A second choice inside the menu's 300 ms wait
// asks for its own page, and that page is the one the shopper gets.
test("from 1440px Tab closes the Sort menu, and a second choice before it closes wins", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the menu is the wide screen's form")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/shop")
  const sort = sortButton(page.getByRole("main"))
  const menu = page.getByRole("menu", { name: "Sort by" })

  await sort.focus()
  await page.keyboard.press("Enter")
  await expect(menu.getByRole("menuitemradio", { name: "Newest" })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(menu).toHaveCount(0)
  await expect(sort).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(menu.getByRole("menuitemradio", { name: "Newest" })).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("Enter")
  await expect(menu).toHaveCount(0)
  await page.waitForLoadState("networkidle")
  await expect(page).toHaveURL(/\/shop\?sort=newest$/)
  await expect(sort).toHaveAccessibleName("Sort: Newest")
  await expect(sort).toBeFocused()
})

test("the second page is a real link with its own canonical", async ({ page, isMobile }) => {
  await page.goto("/shop")
  const main = page.getByRole("main")
  // The seed must fill more than one page: a skip the run decides could hide the case for good (ADR 0052).
  expect(await pieceCount(page)).toBeGreaterThan(24)
  const pagination = main.getByRole("navigation", { name: "Pagination" })
  await (
    isMobile
      ? pagination.getByRole("link", { name: "Next page" })
      : pagination.getByRole("link", { name: "Page 2" })
  ).click()
  await expect(page).toHaveURL(/\/shop\?page=2$/)
  expect(await cards(page).count()).toBeGreaterThan(0)
  if (isMobile) {
    await expect(pagination.getByText(/^Page 2 of \d+$/)).toBeVisible()
  } else {
    await expect(pagination.locator('[aria-current="page"]')).toHaveText("2")
  }
  await expect(
    pagination.getByRole("link", { name: isMobile ? "Previous page" : "Previous", exact: true })
  ).toHaveAttribute("href", "/shop")
  await expectCanonical(page, "/shop?page=2", true)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

// The piece card (05 §7.9, §7.30; ADR-151, ADR-152) on two seeded textiles:
// a small batch of three from the newest arrival batch, which no journey
// buys, carries the arrival badge in its short date and "3 left" beside its
// price; the made-to-order bedspread carries its badge and no count. The
// one-of-a-kind card needs a piece in stock, which the seed has not, so the
// revalidation journey restocks the sold turtle to check it.
const SMALL_BATCH = "/products/ivory-bird-lotus-garden-saree"
const MADE_TO_ORDER = "/products/bird-vine-medallion-bedspread"

function cardFor(page: Page, href: string): Locator {
  return cards(page).filter({ has: page.locator(`a[href="${href}"]`) })
}

// The old case reads a card's craft and district too, which come with slice 41. The store's own
// case after it checks the rest.
test.skip("slice 41: a small batch's card counts what is left, and a made-to-order card shows only its badge", async ({
  page,
}) => {
  await page.goto("/shop/textiles")
  const batch = cardFor(page, SMALL_BATCH)
  await expect(batch.locator('[data-slot="badge"]')).toHaveText(/^Arrived \d{1,2}\s\p{L}{3,4}$/u)
  // A category mixes crafts, so its cards keep the craft and district (ADR-244).
  await expect(batch.getByText("Kantha, Birbhum")).toBeVisible()
  await expect(batch.getByText("3 left", { exact: true })).toBeVisible()

  const made = cardFor(page, MADE_TO_ORDER)
  await expect(made.locator('[data-slot="badge"]')).toHaveText("Made to order")
  await expect(made.getByText(/\d+ left/)).toHaveCount(0)
  await expectNoOverflow(page)
})

test("a small batch's card has its arrival's badge and counts what is left, and a made-to-order card only its badge", async ({
  page,
}) => {
  await page.goto("/shop/textiles")
  const batch = cardFor(page, SMALL_BATCH)
  await expect(batch.locator('[data-slot="badge"]')).toHaveText(/^Arrived \d{1,2}\s\p{L}{3,4}$/u)
  await expect(batch.getByText("3 left", { exact: true })).toBeVisible()

  const made = cardFor(page, MADE_TO_ORDER)
  await expect(made.locator('[data-slot="badge"]')).toHaveText("Made to order")
  await expect(made.getByText(/\d+ left/)).toHaveCount(0)
  await expectNoOverflow(page)
})

test("a category lists its own pieces under its name, and an unknown one is not found", async ({
  page,
  isMobile,
}) => {
  await page.goto("/shop/textiles")
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Textiles")
  const breadcrumb = main.getByRole("navigation", { name: "Breadcrumb" })
  await expect(
    breadcrumb.getByRole("link", {
      name: isMobile ? "Back to All pieces" : "All pieces",
      exact: true,
    })
  ).toHaveAttribute("href", "/shop")
  await expect(main.locator("form")).toHaveAttribute("action", "/shop/textiles")
  const total = await pieceCount(page)
  expect(total).toBeGreaterThan(0)
  await expect(cards(page)).toHaveCount(Math.min(total, 24))
  await expect(main.getByText(/^Free delivery/)).toHaveCount(0)
  await expectCanonical(page, "/shop/textiles", true)
  await expectNoOverflow(page)
  await expectAccessible(page)

  await page.goto("/shop/no-such-category")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(NOT_FOUND_HEADING)
  // Next writes the noindex tag for a not-found route; every robots tag on
  // the page must agree.
  const robots = page.locator('meta[name="robots"]')
  expect(await robots.count()).toBeGreaterThan(0)
  for (const tag of await robots.all()) await expect(tag).toHaveAttribute("content", /noindex/)
})

// The store's own (ADR 0061): the address alone filters a listing by price band and item type,
// and each page's link keeps the filter. The seed is the old store's
// catalogue (ADR 0053): 32 of its pieces cost under ₹1,000, and its diaries are home and living.
test("the address filters a listing by price band and item type, and each page's link keeps the filter", async ({
  page,
}) => {
  await page.goto("/shop")
  const all = await pieceCount(page)
  await page.goto("/shop?price=under-1000")
  const main = page.getByRole("main")
  const cheap = await pieceCount(page)
  expect(cheap).toBeGreaterThan(24)
  expect(cheap).toBeLessThan(all)
  expect((await prices(page)).every((rupees) => rupees < 1000)).toBe(true)
  await expect(
    main
      .getByRole("navigation", { name: "Pagination" })
      .locator('a[href="/shop?price=under-1000&page=2"]')
      .first()
  ).toHaveCount(1)
  await expectCanonical(page, "/shop", false)

  await page.goto("/shop/home-and-living?type=diary")
  const titles = await cards(page).getByRole("heading").allTextContents()
  expect(titles.length).toBeGreaterThan(0)
  for (const title of titles) expect(title).toMatch(/ Diary$/)
  await expectCanonical(page, "/shop/home-and-living", false)
})

// The lines of the old category journey above that wait, moved here whole (ADR 0055): the
// listing's filters come with slice 4, and the brand card and the end panel with it. The form's
// own line went back into the journey with lesson 53 (ADR 0057).
test.skip("slice 4: a category's listing has its filters from twelve pieces, the brand card and the end panel", async ({
  page,
}) => {
  await page.goto("/shop/textiles")
  const main = page.getByRole("main")
  const total = await pieceCount(page)
  // The filters appear only from twelve pieces (E.4.2).
  await expect(page.locator("[data-facet-panel]")).toHaveCount(total >= 12 ? 1 : 0)
  await expect(filtersButton(main)).toHaveCount(total >= 12 ? 1 : 0)
  await expectBrandCard(page)

  // The last page closes with the end panel: the rest of the stall, on the shop.
  const lastPage = Math.ceil(total / 24)
  if (lastPage > 1) await page.goto(`/shop/textiles?page=${lastPage}`)
  await expect(main.getByText("That's every piece in Textiles")).toBeVisible()
  await expect(main.getByText(/^\d+ more pieces? waits? in the rest of the stall\.$/)).toBeVisible()
  await expect(main.getByRole("link", { name: /^See all \d+ pieces$/ })).toHaveAttribute(
    "href",
    "/shop"
  )
})

// The old test "the server writes the filters and sort as one plain GET form, whole" is the next
// two: Sort's lines run from lesson 53, and the filters' three lines wait for them (ADR 0057).
test("the server writes Sort as one plain GET form, whole", async ({ page }) => {
  // The form is HTML the server wrote, read as a crawler reads it: no
  // method, so GET; the three orders as named fields, and a submit button.
  const response = await page.request.get("/shop")
  expect(response.ok()).toBe(true)
  const html = await response.text()
  expect(html).toMatch(/<form[^>]* action="\/shop"[^>]*>/)
  expect(html).not.toMatch(/<form[^>]* method=/)
  expect(html.match(/<input type="radio"[^>]* name="sort"/g)).toHaveLength(3)
  expect(html).toMatch(/<input type="radio"[^>]* name="sort" checked="" value="newest"/)
  expect(html).toContain(">Sort</button>")
  expect(html).toContain('href="/shop?page=2"')
})

// The old case's craft line waits for the crafts in the next case, whole (ADR 0062). The item
// type's line stands in for it here.
test("the server writes the filters into the same GET form, whole", async ({ page }) => {
  // The facets as named fields, their submit button, and the Filters pill
  // as a disclosure.
  const html = await (await page.request.get("/shop")).text()
  expect(html).toMatch(/<input type="checkbox"[^>]* name="type"[^>]* value="[a-z-]+"/)
  expect(html).toContain(">Show pieces</button>")
  expect(html).toMatch(
    /<details data-filters-toggle="">\s*<summary aria-label="Filters" aria-controls="listing-filters"/
  )
})

test.skip("slice 41: the server writes the craft facet's boxes into the same GET form", async ({
  page,
}) => {
  const html = await (await page.request.get("/shop")).text()
  expect(html).toMatch(/<input type="checkbox"[^>]* name="craft"[^>]* value="[a-z-]+"/)
})

// The store's own (ADR 0064): below 1,440 px the Filters pill opens the filter sheet, which holds
// its ticks until "Show pieces" applies them at the address the listing's links write: the filter,
// then the sort order. Closing it any other way drops them. The old store's journey above counts as
// it goes (ADR 0065). The seed is the old store's catalogue (ADR 0053): 32 of its pieces cost under
// ₹1,000, and the button says so before it is pressed.
test("below 1440px the Filters pill opens the filter sheet, and Show pieces applies its ticks", async ({
  page,
}) => {
  await page.goto("/shop?sort=price_asc")
  const main = page.getByRole("main")
  const filters = filtersButton(main)
  await expect(filters).toHaveAccessibleName("Filters")
  await expect(filters).toHaveAttribute("aria-haspopup", "dialog")
  await expect(page.locator("[data-facet-panel]")).toBeHidden()

  await filters.click()
  const sheet = filterSheet(page)
  // While the sheet is open the page under it is out of the accessibility tree, so the pill is
  // found by its markup.
  await expect(page.locator('main button[aria-label^="Filters"]')).toHaveAttribute(
    "aria-expanded",
    "true"
  )
  await expect(sheet.locator("legend")).toHaveText(["Item type", "Price"])
  // The focus starts on the first box, and nothing is ticked yet to clear.
  await expect(sheet.getByRole("checkbox").first()).toBeFocused()
  await expect(sheet.getByRole("button", { name: "Clear all filters" })).toHaveCount(0)

  const box = sheet.getByRole("checkbox", { name: /^Under ₹1,000 \d+ pieces$/ })
  // The row reads "Under ₹1,000 32 pieces": the count is the number before "pieces".
  const row = await box.locator("xpath=ancestor::label[1]").textContent()
  const cheap = Number(row?.match(/(\d+) pieces?$/)?.[1])
  await box.check()
  // A tick waits in the sheet: the address stays.
  await expect(page).toHaveURL(/\/shop\?sort=price_asc$/)
  await expect(sheet.getByRole("button", { name: "Clear all filters" })).toBeVisible()
  await expectNoOverflow(page)
  await expectAccessible(page)

  await sheet.getByRole("button", { name: `Show ${cheap} pieces` }).click()
  await expect(page).toHaveURL(/\/shop\?price=under-1000&sort=price_asc$/)
  await expect(sheet).toHaveCount(0)
  await expect(filters).toBeFocused()
  await expect(filters).toHaveAccessibleName("Filters, 1 applied")
  expect(await pieceCount(page)).toBe(cheap)
  expect((await prices(page)).every((rupees) => rupees < 1000)).toBe(true)

  // "Clear all filters" unticks every box in the sheet, and Escape drops that: the address stays.
  await filters.click()
  await expect(box).toBeChecked()
  await sheet.getByRole("button", { name: "Clear all filters" }).click()
  await expect(box).not.toBeChecked()
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(filters).toBeFocused()
  await expect(page).toHaveURL(/\/shop\?price=under-1000&sort=price_asc$/)
  // Opened again, the sheet shows what the address applies.
  await filters.click()
  await expect(box).toBeChecked()
})

// The store's own (ADR 0064): on a phone the sheet's two buttons keep their words on one line, side
// by side, or a row each once they can't, as Filters and Sort do (ADR 0062). Since lesson 61 the
// button's words hold a count, so which of the two depends on the number and the font, and the case
// takes either (ADR 0065). With the text at twice its size they take a row each, and still hold
// their words.
test("on a phone the filter sheet's buttons keep their words whole, at twice the text's size too", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the sheet's buttons pair up on a phone")
  await page.goto("/shop?price=under-1000")
  await filtersButton(page.getByRole("main")).click()
  const sheet = filterSheet(page)
  await expect(sheet.getByRole("button", { name: /^Show \d+ pieces$/ })).toBeVisible()
  // Both buttons' boxes in one frame, since the sheet slides in: Clear all filters, then the count.
  const footer = () =>
    sheet.evaluate((dialog) =>
      [/^Clear all filters$/, /^Show \d+ pieces$/].map((words) => {
        const button = [...dialog.querySelectorAll("button")].find((one) =>
          words.test(one.textContent?.trim() ?? "")
        )
        const box = button!.getBoundingClientRect()
        return { top: box.top, bottom: box.bottom, height: box.height }
      })
    )
  // Each on one line: the link's 44 px and the large button's 52 px. Side by side, or the count
  // under the link.
  await expect
    .poll(async () => {
      const [clear, show] = await footer()
      const sideBySide = Math.abs(clear!.top + clear!.bottom - (show!.top + show!.bottom)) <= 2
      return clear!.height <= 44 && show!.height <= 52 && (sideBySide || show!.top >= clear!.bottom)
    })
    .toBe(true)

  // A row each. The sheet is drawn outside the main content, so the box check reads the sheet.
  await enlargeText(page, 200)
  await expect
    .poll(async () => {
      const [clear, show] = await footer()
      return show!.top >= clear!.bottom
    })
    .toBe(true)
  await expectTextInsideBoxes(page, sheet)
})

// The store's own (ADR 0062): on a phone Filters and Sort take half the row each, or a row each once
// Sort's words can't show whole in half of it. Whatever the order, each pill keeps its words on one
// line. With the text at twice its size, the two still fit the screen and hold their words.
for (const [order, address] of [
  ["Newest", "/shop"],
  ["Price, high to low", "/shop?sort=price_desc"],
] as const) {
  test(`on a phone Filters and Sort share the row or take a row each, sorted by ${order}`, async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "the two pills pair up on a phone")
    await page.goto(address)
    const main = page.getByRole("main")
    const sort = sortButton(main)
    await expect(sort).toHaveAccessibleName(`Sort: ${order}`)
    const filtersPill = filtersButton(main)
    const filters = (await filtersPill.boundingBox())!
    const sorted = (await sort.boundingBox())!
    // A pill is 44 px tall while its words fit on one line.
    expect(filters.height).toBeLessThanOrEqual(44)
    expect(sorted.height).toBeLessThanOrEqual(44)
    // Half the row each, side by side, or the whole row each, Sort under Filters.
    expect(Math.abs(sorted.width - filters.width)).toBeLessThanOrEqual(1)
    if (Math.abs(sorted.y - filters.y) > 1) {
      expect(sorted.y).toBeGreaterThanOrEqual(filters.y + filters.height)
      expect(Math.abs(sorted.x - filters.x)).toBeLessThanOrEqual(1)
    }

    // At twice the text's size the header's icons run past a 360 px screen, as before this lesson
    // (lesson 58's Issue), so the case reads the pills' own edges.
    await enlargeText(page, 200)
    const screen = page.viewportSize()!.width
    for (const pill of [filtersPill, sort]) {
      const box = (await pill.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(screen)
    }
    await expectTextInsideBoxes(page)
  })
}

// The store's own (ADR 0063): a chip for each applied filter, named as the panel names its box,
// each a link that removes its own value and keeps the sort; then "Clear all filters". A filter
// that matches nothing keeps its chips and says so, with one "Clear all filters". Every diary
// costs under ₹1,000 on the seed, so diaries of ₹10,000 and over match nothing.
test("a chip removes its filter, and a filter that matches nothing says so and clears", async ({
  page,
  isMobile,
}) => {
  await page.goto("/shop?type=diary&sort=price_asc")
  const main = page.getByRole("main")
  const chips = main.getByRole("list", { name: "Applied filters" })
  const diaries = await pieceCount(page)
  expect(diaries).toBeGreaterThan(0)
  await expect(chips.getByRole("link", { name: "Remove filter: Diary" })).toHaveAttribute(
    "href",
    "/shop?sort=price_asc"
  )
  await expect(chips.getByRole("link", { name: "Clear all filters" })).toHaveAttribute(
    "href",
    "/shop?sort=price_asc"
  )

  await page.goto("/shop?type=diary&price=10000-and-over")
  await expect(main.getByRole("heading", { name: "No pieces match these filters" })).toBeVisible()
  await expect(main.getByRole("status")).toHaveText(/^0 pieces/)
  await expect(chips.getByRole("link")).toHaveText(["Diary", "₹10,000 and over"])
  await expect(main.getByRole("link", { name: "Clear all filters" })).toHaveCount(1)
  await expect(cards(page)).toHaveCount(0)
  await expectNoOverflow(page)
  await expectAccessible(page)
  if (!isMobile) {
    // From 1,440 px the panel is taller than the empty state, and the toolbar stays on top of it.
    await page.setViewportSize({ width: 1440, height: 900 })
    const count = (await main.getByRole("status").boundingBox())!
    const empty = (await main
      .getByRole("heading", { name: "No pieces match these filters" })
      .boundingBox())!
    expect(empty.y - (count.y + count.height)).toBeLessThan(120)
    await page.setViewportSize({ width: 1280, height: 720 })
  } else {
    // With the text at twice its size, each chip still ends inside the screen and holds its words.
    // The header runs past the screen at that size (lesson 58's Issue), so the case reads the chips.
    await enlargeText(page, 200)
    const screen = page.viewportSize()!.width
    for (const chip of await chips.getByRole("link").all()) {
      const box = (await chip.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(screen)
    }
    await expectTextInsideBoxes(page)
    await enlargeText(page, 100)
  }

  // The chip takes its own band away and leaves Diary.
  await chips.getByRole("link", { name: "Remove filter: ₹10,000 and over" }).click()
  await expect(page).toHaveURL(/\/shop\?type=diary$/)
  await expect.poll(() => pieceCount(page)).toBe(diaries)
  await chips.getByRole("link", { name: "Clear all filters" }).click()
  await expect(page).toHaveURL(/\/shop$/)
  await expect(chips).toHaveCount(0)
  expect(await pieceCount(page)).toBeGreaterThan(diaries)
})

// The store's own (ADR 0058): with the page's scripts on, a sort chosen in the sheet changes the page
// without a full load. The title and the count's status name the sort order, and the sort order
// holds over the listing's pages.
test("a sort keeps the page, names the sort order in the title, and holds over the listing's pages", async ({
  page,
}) => {
  await page.goto("/shop")
  const main = page.getByRole("main")
  const sort = sortButton(main)
  await expect(sort).toHaveAccessibleName("Sort: Newest")
  await expect(page).toHaveTitle(/^All pieces \|/)
  // A mark on the window: a full load would wipe it.
  await page.evaluate(() => Object.assign(window, { sameLoad: true }))

  await chooseSort(page, "Price, low to high")
  await expect(page).toHaveURL(/\/shop\?sort=price_asc$/)
  await expect(sort).toHaveAccessibleName("Sort: Price, low to high")
  await expect(sort).toBeFocused()
  await expect(page).toHaveTitle(/^All pieces, sorted by price, low to high \|/)
  // Next.js's announcer reads the h1, so the status is what a screen reader hears.
  await expect(main.getByRole("status")).toHaveText(/^\d+ pieces, sorted by price, low to high$/)
  expect(await page.evaluate(() => "sameLoad" in window)).toBe(true)
  const first = await prices(page)
  expect(first).toEqual([...first].sort((a, b) => a - b))

  // The second page goes on where the first ended, at the same or a higher price.
  const next = main
    .getByRole("navigation", { name: "Pagination" })
    .locator('a[href="/shop?sort=price_asc&page=2"]')
    .first()
  await expect(next).toHaveCount(1)
  await page.goto("/shop?sort=price_asc&page=2")
  const second = await prices(page)
  expect(second).toEqual([...second].sort((a, b) => a - b))
  expect(second[0]).toBeGreaterThanOrEqual(first.at(-1)!)
  await expectCanonical(page, "/shop", false)
})

// The store's own (ADR 0057): until the page's scripts run, and without them, Sort is the list of
// radios. With the text at twice its size the list is still whole on the screen. The page's own
// scripts never arrive here, while the test's own still run, so it can enlarge the text.
test("without the page's scripts, Sort's list stays whole on the screen at twice the text's size", async ({
  page,
}) => {
  await page.route("**/_next/static/**/*.js", (route) => route.abort())
  await page.goto("/shop")
  const sort = page
    .getByRole("main")
    .locator("details", { has: page.locator("summary", { hasText: /^Sort/ }) })
  await expect(sort.locator("summary")).toHaveText("Sort Newest")
  await sort.locator("summary").click()
  const list = sort.getByRole("group", { name: "Sort by" })
  await expect(list).toBeVisible()
  await expect(sort.getByRole("radio", { name: "Newest" })).toBeChecked()
  await enlargeText(page, 200)
  const box = (await list.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test("with the page's scripts off, Sort is a form whose submit sorts", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto("/shop")
  // The form is whole in the server's HTML, and the browser submits it as it
  // would for a shopper: the chosen radio, then the Sort button. (The old
  // store's listing waits hidden without scripts. This store's listing
  // pages block, so the listing shows: ADR 0048.)
  const form = page.locator('form[action="/shop"]')
  await form
    .locator('input[name="sort"][value="price_asc"]')
    .evaluate((radio: HTMLInputElement) => (radio.checked = true))
  const submit = form.locator('button[type="submit"]', { hasText: /^Sort$/ })
  await submit.evaluate((button: HTMLButtonElement) => button.form?.requestSubmit(button))
  await page.waitForURL(/\/shop\?sort=price_asc$/)
  const listed = (await page.locator("article").getByText(PRICE).allTextContents()).map((text) =>
    Number(text.replace(/[₹,]/g, ""))
  )
  expect(listed.length).toBeGreaterThan(0)
  expect(listed).toEqual([...listed].sort((a, b) => a - b))
  await context.close()
})

test("with the page's scripts off, the filters are a form whose Show pieces filters", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto("/shop/home-and-living")
  // As with Sort: the form is whole in the server's HTML, and the browser
  // submits the ticked box with "Show pieces".
  const form = page.locator('form[action="/shop/home-and-living"]')
  await form
    .locator('input[name="type"][value="diary"]')
    .evaluate((box: HTMLInputElement) => (box.checked = true))
  const submit = form.locator('button[type="submit"]', { hasText: /^Show pieces$/ })
  await submit.evaluate((button: HTMLButtonElement) => button.form?.requestSubmit(button))
  await page.waitForURL(/\/shop\/home-and-living\?(?=.*type=diary)/)
  await expect(page.locator('a[aria-label="Remove filter: Diary"]')).toHaveCount(1)
  await expect(page.locator('input[name="type"][value="diary"]')).toBeChecked()
  await context.close()
})
