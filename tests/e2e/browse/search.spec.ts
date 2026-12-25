import { expect, test, type Locator, type Page } from "@playwright/test"

import {
  NOT_FOUND_HEADING,
  chooseSort,
  expectAccessible,
  expectCardsPerRow,
  expectNoOverflow,
  expectPageHeading,
  filterSheet,
  filtersButton,
  headerRow,
  sortButton,
  waitForHydration,
  waitForStillPage,
} from "./checks"
import { expectLoader, holdPages, loader, watchPrefetches } from "../loader"

// The old store's search.spec.ts: /search over the seeded catalogue, at a laptop's width and a
// phone's. Before a search the page offers its field, focused, and the crafts as pills with their
// counts; on a phone it covers the screen, with Cancel back to the page the shopper came from, and
// Back behaves. The header's field from 1,024 px and its icon below it both reach the page. A
// craft's other spelling finds the craft's pieces. Results show the count and the term, Sort and
// the end panel. A search with no match has a page of its own. Every state asks not to be indexed,
// and axe passes at both widths.
//
// What differs from the old file (ADR 0123): the old craft rail is Shop by type here, on the start
// too, and the last cases are the store's own.

function cards(page: Page): Locator {
  return page.getByRole("main").locator("form").getByRole("article")
}

// The page's own field, not the header's (which shows from 1024px).
function pageField(page: Page): Locator {
  return page.getByRole("main").getByRole("search").getByRole("searchbox")
}

// The header's field, which shows from 1,024 px. Below that an icon stands for it.
function headerField(page: Page): Locator {
  return page.getByRole("banner").getByRole("searchbox", { name: "Search the stall" })
}

// The count the h1 shows, which the toolbar's status repeats for a screen
// reader.
async function pieceCount(page: Page): Promise<number> {
  const status = page.getByRole("main").getByRole("status")
  // Until the listing is ready the one status is the loader's (ADR 0159).
  await expect(status).toHaveText(/\d/)
  return Number((await status.textContent())?.match(/\d+/)?.[0])
}

async function cardHrefs(page: Page): Promise<string[]> {
  const links = cards(page).getByRole("link")
  await expect(links.first()).toBeVisible()
  return (await links.evaluateAll((anchors) => anchors.map((a) => a.getAttribute("href")))).filter(
    (href): href is string => href !== null
  )
}

async function expectNoindex(page: Page) {
  const robots = page.locator('meta[name="robots"]')
  await expect(robots).toHaveCount(1)
  await expect(robots).toHaveAttribute("content", /^noindex, follow$/)
}

function browseByCraft(page: Page): Locator {
  return page.getByRole("main").getByRole("region", { name: "Browse by craft" })
}

// A craft pill: its name, then its count, named "Kantha 35 pieces".
const PILL = /^[A-Z][\w ]* \d+ pieces?$/

// Before a search: the page's heading, its field with the focus as it opens, the crafts as pills
// with their counts, what a search covers, and Shop by type: under the header from 768 px, and
// after the crafts on a phone. There the page covers the screen with the shell invisible under it,
// and Cancel leads back.
async function expectSearchStart(page: Page, isMobile: boolean) {
  const main = page.getByRole("main")
  await expectPageHeading(main, "Search the stall")
  await expect(pageField(page)).toBeFocused()
  await expect(pageField(page)).toHaveValue("")
  const pills = browseByCraft(page).getByRole("link")
  expect(await pills.count()).toBeGreaterThanOrEqual(2)
  await expect(pills.first()).toHaveAccessibleName(PILL)
  await expect(pills.first()).toHaveAttribute("href", /^\/crafts\/[a-z-]+$/)
  await expect(
    main.getByText(/^Search looks at piece names, crafts, item types and districts\./)
  ).toBeVisible()
  const rail = main.getByRole("navigation", { name: "Shop by type" })
  await expect(rail).toHaveCount(1)
  const [railBox, craftsBox] = [await rail.boundingBox(), await browseByCraft(page).boundingBox()]
  expect(railBox!.y > craftsBox!.y).toBe(isMobile)
  const cancel = main.getByRole("link", { name: "Cancel" })
  if (isMobile) {
    await expect(cancel).toBeVisible()
    await expect(page.getByRole("banner")).toBeHidden()
    await expect(page.getByRole("contentinfo")).toBeHidden()
    expect(await page.locator("[data-search-start]").boundingBox()).toEqual({
      x: 0,
      y: 0,
      ...page.viewportSize(),
    })
  } else {
    await expect(cancel).toBeHidden()
    await expect(page.getByRole("banner")).toBeVisible()
  }
}

test("before a query the page offers its field, focused, and the crafts with their counts", async ({
  page,
  isMobile,
}) => {
  await page.goto("/search")
  await expectSearchStart(page, isMobile)
  await expect(page).toHaveTitle(/^Search the stall \| ArtisanKatha$/)
  await expectNoindex(page)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("on a phone the search icon opens the full-screen search, and Cancel and Back return", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "from 1024 px the header's own field searches")
  await page.goto("/shop")
  await expectPageHeading(page.getByRole("main"), "All pieces")
  const searchLink = page.getByRole("banner").getByRole("link", { name: "Search", exact: true })
  await searchLink.click()
  await expect(page).toHaveURL(/\/search$/)
  await expectSearchStart(page, true)
  // There is no dialog: the search is the page.
  await expect(page.getByRole("dialog")).toHaveCount(0)

  // Cancel goes back to the page the shopper came from.
  const cancel = page.getByRole("main").getByRole("link", { name: "Cancel" })
  await expect(cancel).toHaveAttribute("href", "/shop")
  await cancel.click()
  await expect(page).toHaveURL(/\/shop$/)
  await expectPageHeading(page.getByRole("main"), "All pieces")
  await expect(page.getByRole("banner")).toBeVisible()

  // And Back returns from the search as from any page.
  await searchLink.click()
  await expect(page).toHaveURL(/\/search$/)
  await expect(pageField(page)).toBeFocused()
  await page.goBack()
  await expect(page).toHaveURL(/\/shop$/)
  await expectPageHeading(page.getByRole("main"), "All pieces")
})

test("the header reaches the search page, and a craft's alias finds the craft's pieces", async ({
  page,
  isMobile,
}) => {
  await page.goto("/")
  await expectPageHeading(page.getByRole("main"), /\S/)
  if (isMobile) {
    // Below 1024px the header's search is a link to the page, and
    // the field takes focus after the client navigation too.
    await page.getByRole("banner").getByRole("link", { name: "Search", exact: true }).click()
    await expect(page).toHaveURL(/\/search$/)
    await expectSearchStart(page, true)
    await pageField(page).fill("Dhokra")
    await pageField(page).press("Enter")
  } else {
    // From 1024px the header's own field searches.
    const field = page.getByRole("banner").getByRole("searchbox", { name: "Search the stall" })
    await field.fill("Dhokra")
    await field.press("Enter")
  }

  await expect(page).toHaveURL(/\/search\?q=Dhokra$/)
  const main = page.getByRole("main")
  await expectPageHeading(main, /^\d+ pieces? for Dhokra$/)
  await expect(page.getByRole("banner")).toBeVisible()
  await expect(pageField(page)).toHaveValue("Dhokra")
  await expect(pageField(page)).not.toBeFocused()
  const found = await cardHrefs(page)
  expect(found.length).toBeGreaterThan(0)
  expect(await pieceCount(page)).toBe(found.length)
  await expectNoindex(page)
  await expectNoOverflow(page)
  await expectAccessible(page)

  // "Dhokra" is an alias of Dokra, so the search finds exactly the pieces
  // the shop lists under the Dokra facet, in the same order.
  await page.goto("/shop?craft=dokra")
  expect(await cardHrefs(page)).toEqual(found)
})

test("results show the count and the term, the crafts found, Sort and the end panel", async ({
  page,
  isMobile,
}) => {
  // Every Dokra piece fits one page, so its end panel follows the cards.
  await page.goto("/search?q=Dhokra")
  const main = page.getByRole("main")
  const total = await pieceCount(page)
  expect(total).toBeGreaterThan(0)
  expect(total).toBeLessThanOrEqual(24)
  await expectPageHeading(main, `${total} ${total === 1 ? "piece" : "pieces"} for Dhokra`)
  await expect(main.getByText("All from Dokra.", { exact: true })).toBeVisible()
  await expect(sortButton(main)).toBeVisible()
  await expect(cards(page)).toHaveCount(total)
  // Five across at 1280 px (ADR 0176) and two on a phone.
  await expectCardsPerRow(cards(page), Math.min(total, isMobile ? 2 : 5))
  await expect(main.getByText('That\'s every piece for "Dhokra"', { exact: true })).toBeVisible()
  await expect(main.getByRole("link", { name: "See all crafts" })).toHaveAttribute(
    "href",
    "/crafts"
  )
  // Search's results carry no free-delivery note: the announcement bar says it.
  await expect(main.getByText(/^Free delivery/)).toHaveCount(0)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

// Under twelve pieces no facet panel stands beside the cards, so the widest screen keeps five in a
// row (ADR 0176).
test("results with no facet panel stay five across at 1440 px", async ({ page, isMobile }) => {
  test.skip(isMobile, "the wide rows are a desktop check")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/search?q=Dhokra")
  expect(await pieceCount(page)).toBeLessThan(12)
  await expect(page.locator("[data-facet-panel]")).toHaveCount(0)
  await expectCardsPerRow(cards(page), 5)
  await expectNoOverflow(page)
})

test("results keep the term through the listing's sort", async ({ page }) => {
  await page.goto("/search?q=kantha")
  const main = page.getByRole("main")
  const total = await pieceCount(page)
  expect(total).toBeGreaterThan(0)
  await expectPageHeading(main, `${total} ${total === 1 ? "piece" : "pieces"} for kantha`)
  await expect(pageField(page)).toHaveValue("kantha")
  await expect(cards(page)).toHaveCount(Math.min(total, 24))
  await expect(page).toHaveTitle(/^Pieces matching kantha \| ArtisanKatha$/)

  // The results are the listing's GET form, scoped to the query.
  const form = main.locator("form").filter({ has: sortButton(page) })
  await expect(form).toHaveAttribute("action", "/search")
  await expect(form.locator('input[type="hidden"][name="q"]')).toHaveValue("kantha")
  await chooseSort(page, "Price, low to high")
  await expect(page).toHaveURL(/\/search\?q=kantha&sort=price_asc$/)
  await expectPageHeading(main, `${total} ${total === 1 ? "piece" : "pieces"} for kantha`)
  expect(await pieceCount(page)).toBe(total)
  await expectNoindex(page)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("a query with no match shows the aside, what search covers with the stall's own crafts, the help and the crafts to browse", async ({
  page,
  isMobile,
}) => {
  await page.goto("/search?q=ajrak")
  const main = page.getByRole("main")
  await expectPageHeading(main, "Nothing in the stall matches ajrak")
  await expect(main.getByText("Kuch nahi mila", { exact: true })).toHaveAttribute("lang", "hi-Latn")
  await expect(pageField(page)).toHaveValue("ajrak")
  // Ajrakh is not a craft the registry holds, so no name or alias is within
  // reach of "ajrak" and no suggestion is offered ("kanta" below shows one).
  await expect(main.getByText(/^Did you mean/)).toHaveCount(0)

  // The examples are crafts the stall sells: they are among the crafts to
  // browse, and never the old line's Ajrakh or Kutch.
  const line = main.getByText(/^Search looks at piece names, crafts, item types and districts\./)
  const examples = (await line.textContent())?.match(/Try one word, like (.+) or (.+)\.$/)
  expect(examples).not.toBeNull()
  await expect(main).not.toContainText(/Ajrakh|Kutch/)
  const crafts = browseByCraft(page)
  await expect(crafts.getByRole("heading", { level: 2 })).toHaveText("Browse by craft")
  for (const example of examples!.slice(1)) {
    await expect(crafts.getByRole("link", { name: new RegExp(`^${example}\\b`) })).toBeVisible()
  }
  if (isMobile) {
    // On a phone the crafts are pills with their counts.
    await expect(crafts.getByRole("link").first()).toHaveAccessibleName(PILL)
  } else {
    // From 768px, tiles with English names alone and counts.
    await expect(crafts.locator('[lang="bn"]')).toHaveCount(0)
    await expect(crafts.getByText(/\d+ pieces?$/).first()).toBeVisible()
  }
  await expect(crafts.getByRole("link").first()).toHaveAttribute("href", /^\/crafts\/[a-z-]+$/)

  await expect(main.getByRole("link", { name: "Tell us on WhatsApp" })).toHaveAttribute(
    "href",
    "https://wa.me/917477793196"
  )
  // A count of nothing and a sort over nothing are not shown.
  await expect(main.getByRole("status")).toHaveCount(0)
  await expect(sortButton(main)).toHaveCount(0)
  await expect(cards(page)).toHaveCount(0)
  await expectNoindex(page)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

// The craft tiles, which the home drew too until ADR 0177: from 768 px, where the pills give way to
// them, three across, 20 px apart, and five from 1024 px (ADR-258, ADR-264).
for (const [width, perRow, gutter] of [
  [768, 3, 20],
  [1023, 3, 20],
  [1024, 5, 24],
] as const) {
  test(`the craft tiles are ${perRow} across at ${width} px`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the wide rows are a desktop check")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/search?q=ajrak")
    const tiles = browseByCraft(page).getByRole("listitem").filter({ visible: true })
    await expect(tiles.getByRole("heading", { level: 3 })).toHaveText([
      "Kantha",
      "Sabai",
      "Pattachitra",
      "Dokra",
      "Chhau mask making",
    ])
    await expectCardsPerRow(tiles, perRow)
    const [first, second] = await Promise.all([0, 1].map((index) => tiles.nth(index).boundingBox()))
    expect(Math.round(second!.x - (first!.x + first!.width))).toBe(gutter)
    // The approved design sets the count on a line of its own (Issue 263).
    for (const tile of await tiles.all())
      await expect(tile.getByRole("paragraph")).toHaveText(
        /^\p{L}[\p{L} ]+, West Bengal\d+ pieces?$/u
      )
    await expectNoOverflow(page)
  })
}

test("the craft tiles are reachable by keyboard, one stop each, and lead to the craft", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the tab order across the tiles is a desktop check")
  await page.goto("/search?q=ajrak")
  const tiles = browseByCraft(page).getByRole("listitem").filter({ visible: true })
  const first = tiles.first().getByRole("link")
  await first.focus()
  await expect(first).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(tiles.nth(1).getByRole("link")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/crafts\/sabai$/)
})

test("a misspelt craft offers the craft it probably meant", async ({ page }) => {
  await page.goto("/search?q=kanta")
  const main = page.getByRole("main")
  await expectPageHeading(main, "Nothing in the stall matches kanta")
  const didYouMean = main.getByText(/^Did you mean/)
  await expect(didYouMean).toHaveText("Did you mean Kantha?")
  const suggestion = didYouMean.getByRole("link", { name: "Kantha", exact: true })
  await expect(suggestion).toHaveAttribute("href", "/search?q=Kantha")
  await expectNoOverflow(page)
  await expectAccessible(page)
  await suggestion.click()
  await expect(page).toHaveURL(/\/search\?q=Kantha$/)
  await expectPageHeading(main, /^\d+ pieces? for Kantha$/)
  expect(await pieceCount(page)).toBeGreaterThan(0)
})

// The store's own cases.

test("the start's field has the focus on every visit, and the shell comes back behind it", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "from 1,024 px the header's own field searches")
  // Next.js keeps a page the shopper left, hidden. The second visit must draw the field afresh, and
  // the hidden start must not keep the header invisible.
  await page.goto("/shop")
  const searchLink = page.getByRole("banner").getByRole("link", { name: "Search", exact: true })
  for (let visit = 1; visit <= 2; visit += 1) {
    await searchLink.click()
    await expect(page).toHaveURL(/\/search$/)
    await expect(pageField(page)).toBeFocused()
    await page.getByRole("main").getByRole("link", { name: "Cancel" }).click()
    await expect(page).toHaveURL(/\/shop$/)
    await expect(page.getByRole("banner")).toBeVisible()
    await expect(page.getByRole("contentinfo")).toBeVisible()
  }
})

test("a word typed before the whole page comes stays in the not-found page's field", async ({
  page,
}) => {
  // The newest pieces stream in after the field. The field the shopper types in must be the one
  // that stays.
  await page.goto("/no-such-page", { waitUntil: "commit" })
  const field = pageField(page)
  await field.pressSequentially("kan")
  await page.waitForLoadState("load")
  await expect(field).toHaveValue("kan")
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute("placeholder", "Search pieces, crafts or districts")
})

test("the header's field is 44 px tall and says what a search finds, with no number", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 1,024 px the header's search is an icon")
  await page.goto("/shop")
  const field = page.getByRole("banner").getByRole("searchbox", { name: "Search the stall" })
  await expect(field).toHaveAttribute("placeholder", "Search pieces, crafts or districts")
  // With the text enlarged the words can outgrow the field, and then end in "…".
  await expect(field).toHaveCSS("text-overflow", "ellipsis")
  expect((await field.boundingBox())!.height).toBe(44)
})

test("a search finds a piece by its kind, its material and its state, and a craft by its own script", async ({
  page,
}) => {
  // The header's navigation names the kinds, so a shopper types them (the owner's choice).
  for (const [term, craft] of [
    ["textiles", /^Kantha, /],
    ["metal", /^Dokra, /],
    ["bengal", /./],
    ["কাঁথা", /^Kantha, /],
  ] as const) {
    await page.goto(`/search?q=${encodeURIComponent(term)}`)
    expect(await pieceCount(page), term).toBeGreaterThan(0)
    await expect(cards(page).first().getByText(craft).first(), term).toBeVisible()
  }
})

test("the filters keep the term, and an emptied search shows its newest pieces", async ({
  page,
  isMobile,
}) => {
  await page.goto("/search?q=kantha")
  const main = page.getByRole("main")
  await filtersButton(main).click()
  const sheet = filterSheet(page)
  await expect(sheet.getByText(/^"kantha", \d+ pieces$/)).toBeVisible()
  await sheet.getByRole("checkbox", { name: /^Diary / }).check()
  await sheet.getByRole("button", { name: /^Show \d+ diaries$/ }).click()
  await expect(page).toHaveURL(/\/search\?q=kantha&type=diary$/)
  await expect(main.getByRole("link", { name: "Remove filter: Diary" })).toHaveAttribute(
    "href",
    "/search?q=kantha"
  )
  await expect(
    main.getByText(/^\d+ more pieces for "kantha" wait outside your filters\.$/)
  ).toBeVisible()
  await page.goto("/search?q=kantha&type=basket")
  await expectPageHeading(main, "0 pieces for kantha")
  await expect(main.getByRole("heading", { name: "Newest pieces" })).toBeVisible()
  await expect(main.getByRole("article")).toHaveCount(isMobile ? 4 : 5)
  await expectNoOverflow(page)
})

test("a long word wraps inside the page, and a term with markup is only text", async ({ page }) => {
  const main = page.getByRole("main")
  for (const term of ["w".repeat(120), '<img src=x onerror="alert(1)">']) {
    await page.goto(`/search?q=${encodeURIComponent(term)}`)
    await expectPageHeading(main, `Nothing in the stall matches ${term}`)
    await expectNoOverflow(page)
  }
  // An emoji at the 120th letter is dropped whole, and the page answers (the old store's Issue
  // 668).
  await page.goto(`/search?q=${"a".repeat(119)}${encodeURIComponent("😀")}`)
  await expectPageHeading(main, `Nothing in the stall matches ${"a".repeat(119)}`)
})

// A search from any of the store's fields changes the page in place, as every other step of browsing
// does, and its form is a plain GET form until the store's scripts run (ADR 0165).

/**
 * The forms a shopper searches from: a page each stands on, that page's heading, and its field. The
 * "page not found" page is a missing piece's: at an address that no page of the store has, such as
 * /no-such-page, Next.js 16.5.1 loads the next page whole, after a link too (its render-tree.js,
 * NOT_FOUND_SEGMENT_KEY). Without scripts it is the other way round, so `plain` names that address:
 * a missing piece's page is drawn in the browser, and that address's comes whole.
 */
const FORMS = [
  { form: "header", from: "/shop", plain: "/shop", heading: "All pieces", field: headerField },
  {
    form: "search page",
    from: "/search",
    plain: "/search",
    heading: "Search the stall",
    field: pageField,
  },
  {
    form: "not-found page",
    from: "/products/no-such-piece",
    plain: "/no-such-page",
    heading: NOT_FOUND_HEADING,
    field: pageField,
  },
]

/** The page shows what a search of this term found. */
const expectResults = (page: Page, term: string) =>
  expectPageHeading(page.getByRole("main"), new RegExp(`^\\d+ pieces? for ${term}$`))

/** Each page the browser asks for as a document. A page changed in place asks for none. */
function documentsOf(page: Page): string[] {
  const paths: string[] = []
  page.on("request", (request) => {
    if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return
    const { pathname, search } = new URL(request.url())
    paths.push(`${pathname}${search}`)
  })
  return paths
}

for (const { form, from, heading, field } of FORMS) {
  test(`a search from the ${form} changes the page in place, and Back returns`, async ({
    page,
    isMobile,
  }) => {
    if (field === headerField) test.skip(isMobile, "below 1,024 px the header's search is an icon")
    const documents = documentsOf(page)
    await page.goto(from)
    await expectPageHeading(page.getByRole("main"), heading)
    await waitForHydration(field(page))
    await field(page).fill("Dhokra")
    await field(page).press("Enter")
    await expect(page).toHaveURL(/\/search\?q=Dhokra$/)
    await expectResults(page, "Dhokra")
    await page.goBack()
    await expect(page).toHaveURL(from)
    await expectPageHeading(page.getByRole("main"), heading)
    expect(documents).toEqual([from])
  })
}

const scrolled = (page: Page) => page.evaluate(() => window.scrollY)

// Over results the search page is there already, so Next.js draws no loader of its own.
const EVERYWHERE = [
  ...FORMS,
  { form: "results' own field", from: "/search?q=kantha", field: pageField },
  { form: "header over results", from: "/search?q=kantha", field: headerField },
]

for (const { form, from, field } of EVERYWHERE) {
  test(`a search from the ${form} opens its results at the top, from a page scrolled down`, async ({
    page,
    isMobile,
  }) => {
    if (field === headerField) test.skip(isMobile, "below 1,024 px the header's search is an icon")
    // A little way, with the page's start still on the screen, and past it.
    for (const depth of [48, 600]) {
      await page.goto(from)
      await waitForHydration(field(page))
      await field(page).fill("Dhokra")
      await page.evaluate((y) => window.scrollTo(0, y), depth)
      expect(await scrolled(page)).toBeGreaterThan(0)
      await page.keyboard.press("Enter")
      await expectResults(page, "Dhokra")
      await expect.poll(() => scrolled(page), `from ${depth} px down`).toBe(0)
    }
  })
}

// The address stays as it is, so to Next.js nothing changes. A term of two words has two spellings in
// an address: a form writes its space as "+", and a link from another site may write "%20".
for (const [form, field] of [
  ["results' own field", pageField],
  ["header", headerField],
] as const) {
  test(`the same search again from the ${form} opens its results at the top, from far down`, async ({
    page,
    isMobile,
  }) => {
    if (field === headerField) test.skip(isMobile, "below 1,024 px the header's search is an icon")
    for (const [address, term] of [
      ["kantha", "kantha"],
      ["kantha%20stitch", "kantha stitch"],
    ] as const) {
      await page.goto(`/search?q=${address}`)
      // Until the first results come, a search loads its own as a new page.
      await expectPageHeading(page.getByRole("main"), new RegExp(term))
      await waitForHydration(field(page))
      await field(page).fill(term)
      await page.evaluate(() => window.scrollTo(0, 600))
      expect(await scrolled(page)).toBeGreaterThan(300)
      await page.keyboard.press("Enter")
      await expect.poll(() => scrolled(page), address).toBe(0)
      await expect(pageField(page)).toHaveValue(term)
    }
  })
}

for (const { form, from, field } of EVERYWHERE) {
  test(`a search from the ${form} shows the loader at once, with the header, until its results come`, async ({
    page,
    isMobile,
  }) => {
    if (field === headerField) test.skip(isMobile, "below 1,024 px the header's search is an icon")
    const prefetches = watchPrefetches(page)
    await page.goto(from)
    await waitForHydration(field(page))
    await field(page).fill("Dhokra")
    await prefetches.settle()
    const release = await holdPages(page)
    await field(page).press("Enter")
    await expectLoader(page)
    await expect(page.getByRole("banner").getByRole("link", { name: /^Bag/ })).toBeVisible()
    if (!isMobile) await expect(headerField(page)).toHaveValue("")
    await release()
    await expectResults(page, "Dhokra")
    await expect(loader(page)).toHaveCount(0)
    await expect(page.getByRole("contentinfo")).toBeVisible()
  })
}

test("after each search the header's field is empty, the page's own holds the term, and the next Tab goes on from the results' start", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 1,024 px the header's search is an icon")
  await page.goto("/shop")
  await waitForHydration(headerField(page))
  // The last word is searched twice: its results are on the page already.
  for (const term of ["Dhokra", "kantha", "kantha"]) {
    await headerField(page).fill(term)
    await headerField(page).press("Enter")
    await expectResults(page, term)
    await expect(headerField(page)).toHaveValue("")
    await expect(pageField(page)).toHaveValue(term)
    // Where "Skip to content" leads, past the header's links.
    await expect(page.getByRole("main")).toBeFocused()
    await page.keyboard.press("Tab")
    const rail = page.getByRole("main").getByRole("navigation", { name: "Shop by type" })
    await expect(rail.getByRole("link").first()).toBeFocused()
  }
})

test("on a phone the keyboard closes after each search", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a laptop has no keyboard on its screen")
  await page.goto("/search")
  await waitForHydration(pageField(page))
  // A phone shows its keyboard while a field has the focus.
  for (const term of ["Dhokra", "kantha", "kantha"]) {
    await pageField(page).fill(term)
    await pageField(page).press("Enter")
    await expectResults(page, term)
    await expect(pageField(page)).toHaveValue(term)
    await expect(page.locator("input:focus")).toHaveCount(0)
  }
})

test("the loader covers all of the results, a ticked filter too", async ({ page, isMobile }) => {
  test.skip(isMobile, "the filters stand beside the cards from 1,440 px")
  await page.setViewportSize({ width: 1440, height: 800 })
  await page.goto("/search?q=kantha&type=diary&type=saree")
  await expectResults(page, "kantha")
  await waitForHydration(headerField(page))
  await headerField(page).fill("Dhokra")
  const release = await holdPages(page)
  await page.keyboard.press("Enter")
  await expect(loader(page)).toBeInViewport({ ratio: 1 })
  const showing = await page
    .getByRole("main")
    .evaluate((main) =>
      [...main.querySelectorAll("*:not([role=status], [role=status] *)")]
        .filter((element) => element.checkVisibility({ visibilityProperty: true }))
        .map((element) => element.outerHTML.slice(0, 120))
    )
  expect(showing).toEqual([])
  await release()
})

test("a search from the end of the results shows the loader under the header with no footer", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 1,024 px the header's search is an icon")
  await page.goto("/search?q=kantha")
  await expectResults(page, "kantha")
  await waitForHydration(headerField(page))
  await headerField(page).fill("Dhokra")
  // A shopper's own scroll down, which takes the header's row away once the focus leaves it.
  await page.mouse.wheel(0, 20_000)
  const footer = page.getByRole("contentinfo").getByRole("link").last()
  await expect(footer).toBeInViewport()
  const release = await holdPages(page)
  await page.keyboard.press("Enter")
  await expect(loader(page).locator("svg")).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole("contentinfo")).toBeHidden()
  // The row would take 200 ms to slide away.
  await page.waitForTimeout(400)
  await expect(headerRow(page)).toBeInViewport({ ratio: 1 })
  await release()
  await expectResults(page, "Dhokra")
  await expect(page.getByRole("contentinfo")).toBeVisible()
})

test("while a search waits, another search takes its place, and a link leaves it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 1,024 px the header's search is an icon")
  await page.goto("/search?q=diary")
  await expectResults(page, "diary")
  await waitForHydration(headerField(page))
  const search = async (term: string) => {
    await headerField(page).fill(term)
    await headerField(page).press("Enter")
    await expectLoader(page)
  }
  let release = await holdPages(page)
  await search("Dhokra")
  await search("kantha")
  await release()
  await expect(page).toHaveURL(/\/search\?q=kantha$/)
  await expectResults(page, "kantha")

  release = await holdPages(page)
  await search("Dhokra")
  await page.getByRole("banner").getByRole("link", { name: "Textiles" }).click()
  await release()
  await expect(page).toHaveURL(/\/shop\/textiles$/)
  await expectPageHeading(page.getByRole("main"), "Textiles")
  await expect(page.getByRole("contentinfo")).toBeVisible()
  // The search left behind doesn't cover the results it was made from.
  await page.goBack()
  await expectResults(page, "kantha")
  await expect(loader(page)).toHaveCount(0)
})

test("Enter in an empty field opens the search's start, with the focus in its field", async ({
  page,
  isMobile,
}) => {
  await page.goto(isMobile ? "/search" : "/shop")
  const field = isMobile ? pageField(page) : headerField(page)
  await waitForHydration(field)
  await field.press("Enter")
  await expect(page).toHaveURL(/\/search\?q=$/)
  await expectSearchStart(page, isMobile)
})

for (const { form, plain, field } of FORMS) {
  test(`without the store's own scripts, a search from the ${form} loads its results`, async ({
    page,
    isMobile,
  }) => {
    if (field === headerField) test.skip(isMobile, "below 1,024 px the header's search is an icon")
    const documents = documentsOf(page)
    await page.route("**/_next/static/**/*.js*", (route) => route.abort())
    await page.goto(plain)
    await field(page).fill("Dhokra")
    await field(page).press("Enter")
    await expect(page).toHaveURL(/\/search\?q=Dhokra$/)
    await expectResults(page, "Dhokra")
    await expect(pageField(page)).toHaveValue("Dhokra")
    expect(documents).toEqual([plain, "/search?q=Dhokra"])
  })
}

test("a search from an address the store has no page for shows its results at the top", async ({
  page,
}) => {
  await page.goto("/no-such-page")
  await waitForHydration(pageField(page))
  await pageField(page).fill("Dhokra")
  await page.evaluate(() => window.scrollTo(0, 48))
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/search\?q=Dhokra$/)
  await expectResults(page, "Dhokra")
  await expect.poll(() => scrolled(page)).toBe(0)
  await page.goBack()
  await expectPageHeading(page.getByRole("main"), NOT_FOUND_HEADING)
})

for (const [from, heading] of [
  ["/shop", "All pieces"],
  ["/search?q=kantha", /^\d+ pieces for kantha$/],
] as const) {
  test(`Back from a search made far down ${from} returns to the place`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "below 1,024 px the header's search is an icon")
    await page.goto(from)
    await expectPageHeading(page.getByRole("main"), heading)
    await waitForHydration(headerField(page))
    await headerField(page).fill("Dhokra")
    await page.evaluate(() => window.scrollTo(0, 1400))
    await page.keyboard.press("Enter")
    await expectResults(page, "Dhokra")
    await page.goBack()
    await expectPageHeading(page.getByRole("main"), heading)
    await expect.poll(async () => Math.abs((await scrolled(page)) - 1400)).toBeLessThan(80)
  })
}

// The browser goes back to the place before the old results are drawn again, so the page being left
// decided where Back landed (ADR 0179). Ten pieces for "Dhokra" end 1,169 px down and cut the place
// off. Kantha's sarees are in both lists, and the browser followed one of them 426 px too far.
const KANTHA = /^\d+ pieces for kantha$/
for (const [left, term, results] of [
  ["shorter results", "Dhokra", /for Dhokra$/],
  ["results that share its pieces", "saree", /for saree$/],
  ["a search with no match", "ajrak", /matches ajrak$/],
] as const) {
  for (const card of [16, 23]) {
    test(`Back from ${left} returns to the ${card + 1}th piece`, async ({ page, isMobile }) => {
      test.skip(isMobile, "below 1,024 px the header's search is an icon")
      await page.goto("/search?q=kantha")
      await expectPageHeading(page.getByRole("main"), KANTHA)
      await waitForHydration(headerField(page))
      await headerField(page).fill(term)
      await cards(page)
        .nth(card)
        .evaluate((piece) => piece.scrollIntoView())
      const place = await scrolled(page)
      await page.keyboard.press("Enter")
      await expectPageHeading(page.getByRole("main"), results)
      await page.waitForLoadState("networkidle")
      await page.goBack()
      await expectPageHeading(page.getByRole("main"), KANTHA)
      await waitForStillPage(page)
      expect(await scrolled(page)).toBe(place)
    })
  }
}

test("Back from a search's second page returns to the foot of the first", async ({ page }) => {
  await page.goto("/search?q=kantha")
  await expectPageHeading(page.getByRole("main"), KANTHA)
  await waitForHydration(pageField(page))
  const second = page.getByRole("main").getByRole("link", { name: /^Next/ })
  await second.scrollIntoViewIfNeeded()
  const place = await scrolled(page)
  await second.click()
  await expect(page).toHaveURL(/page=2$/)
  await expect.poll(() => scrolled(page)).toBeLessThan(place)
  await page.waitForLoadState("networkidle")
  await page.goBack()
  await expect(second).toBeVisible()
  await waitForStillPage(page)
  expect(await scrolled(page)).toBe(place)
})

test("Back from a phone's search screen returns to the place in the results", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "from 1,024 px the header's own field searches")
  await page.goto("/search?q=kantha")
  await expectPageHeading(page.getByRole("main"), KANTHA)
  await waitForHydration(pageField(page))
  await page.evaluate(() => window.scrollTo(0, 3000))
  await page.evaluate(() => window.scrollTo(0, 2900))
  const icon = page.getByRole("banner").getByRole("link", { name: "Search" })
  await expect(icon).toBeInViewport()
  // By touch itself: a locator's own tap first brings the icon to the middle of the screen.
  const box = (await icon.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expectSearchStart(page, isMobile)
  await page.waitForLoadState("networkidle")
  await page.goBack()
  await expectPageHeading(page.getByRole("main"), KANTHA)
  await waitForStillPage(page)
  expect(await scrolled(page)).toBe(2900)
})

// Until the old results are drawn the page has more room than it needs (keep-place.tsx). Some presses
// draw no others: Forward straight after Back, and Back over "Skip to content". The room goes there too.
test("a page of results still ends at its footer after a quick Back and Forward, and after Back from Skip to content", async ({
  page,
}) => {
  const expectPageEndsAtFooter = () =>
    expect
      .poll(() =>
        page.evaluate(() => {
          const footer = document.querySelector("body > footer")!.getBoundingClientRect()
          return document.documentElement.scrollHeight - (footer.bottom + window.scrollY)
        })
      )
      .toBeLessThan(2)
  await page.goto("/search?q=kantha")
  await expectPageHeading(page.getByRole("main"), KANTHA)
  await waitForHydration(pageField(page))
  await expectPageEndsAtFooter()
  await pageField(page).fill("Dhokra")
  await pageField(page).press("Enter")
  await expectResults(page, "Dhokra")
  await page.waitForLoadState("networkidle")

  // Forward as soon as Back has moved the address, before the old results are drawn.
  await page.evaluate(() => {
    window.addEventListener("popstate", () => history.forward(), { once: true, capture: true })
    history.back()
  })
  await expect(page).toHaveURL(/\?q=Dhokra$/)
  await expectResults(page, "Dhokra")
  await expectPageEndsAtFooter()

  await page.getByRole("link", { name: "Skip to content" }).focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/#content$/)
  await page.goBack()
  await expect(page).not.toHaveURL(/#content$/)
  await expectPageEndsAtFooter()
})

test("a field that had the focus before the store's scripts ran shows the loader at once too", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 1,024 px the header's search is an icon")
  const prefetches = watchPrefetches(page)
  let run = () => {}
  const scripts = new Promise<void>((resolve) => (run = resolve))
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await scripts
    await route.continue()
  })
  await page.goto("/shop", { waitUntil: "commit" })
  await headerField(page).focus()
  run()
  await waitForHydration(headerField(page))
  await expect(headerField(page)).toBeFocused()
  await page.keyboard.type("Dhokra")
  await prefetches.settle()
  const release = await holdPages(page)
  await page.keyboard.press("Enter")
  await expectLoader(page)
  await release()
  await expectResults(page, "Dhokra")
})

test("a search from a page of results that doesn't exist shows its results", async ({ page }) => {
  // The search page's own address answers "page not found" here, and Next.js keeps that page for as
  // long as only the search in the address changes.
  await page.goto("/search?q=kantha&page=99")
  await expectPageHeading(page.getByRole("main"), NOT_FOUND_HEADING)
  await waitForHydration(pageField(page))
  await pageField(page).fill("Dhokra")
  await pageField(page).press("Enter")
  await expect(page).toHaveURL(/\/search\?q=Dhokra$/)
  await expectResults(page, "Dhokra")
})

test("Search pressed twice on the not-found page searches for the word once", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "a phone's keyboard sends the search, and the button is hidden")
  await page.goto("/products/no-such-piece")
  await waitForHydration(pageField(page))
  // On a slow connection the page stands after the first press, with its field emptied.
  const release = await holdPages(page, { prefetches: true })
  await pageField(page).fill("Dhokra")
  await page.getByRole("main").getByRole("button", { name: "Search", exact: true }).dblclick()
  await release()
  await expectResults(page, "Dhokra")
  await expect(page).toHaveURL(/\/search\?q=Dhokra$/)
})
