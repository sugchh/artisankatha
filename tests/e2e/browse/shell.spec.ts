import { expect, test, type Locator, type Page } from "@playwright/test"

import { checkoutFrom } from "../checkout/journey"
import { signInCiShopper } from "../ci-shopper"
import {
  NOT_FOUND_HEADING,
  enlargeText,
  expectAccessible,
  expectCardsPerRow,
  expectFocusNeverBehindBar,
  expectNoOverflow,
  expectPageHeading,
  expectTextInsideBoxes,
  filterSheet,
  filtersButton,
  headerRow,
  openOverPinnedRow,
  scrollPaddingTop,
  sortButton,
  waitForStreamedSections,
} from "./checks"

// The shell journey (04 T4.1, E.7; 05 §7.21 to §7.23, §7.33; ADR-137,
// ADR-147, ADR-148, ADR-149, ADR-152, ADR-252): every storefront route renders inside
// Haat's shell, served by this stack's storefront. The home and a missing
// path show the skip link, the announcement's two sentences (side by side
// at 1280 px, one under the other at 360, ADR-244), the header with the mark, the search, Help, the account and the bag as icons with no words, the
// navigation (a row at 1280, the menu at 360) with every target, and the
// footer with its columns, the chalk sign-off and the legal row; the craft
// rail heads the browse pages with the current craft marked; the header's
// top row is pinned to the top of the screen while the announcement bar and
// the navigation scroll away, unless it cannot keep its lines or the screen
// is short, no focused control is ever behind it, and an overlay leaves it
// where it was (ADR-253); at 768 the
// tablet header shows, the menu opens and closes, and search opens the
// search page; the lockup is the mark
// alone below 768 and the mark with the wordmark from 768; one font file is
// preloaded, and a craft page's native name is drawn in the device's own
// face, with no Bengali file fetched (ADR-242); axe passes, and nothing
// overflows the viewport at 360, 768 and 1280, nor with the text enlarged at
// 360 to 1024 on the home, a piece's page, the listing, the crafts index, Help,
// About, a missing path, the policies, Privacy, the empty bag and checkout,
// and the Blog's index and a post (ADR-182, ADR-190, ADR-191, ADR-319),
// where the index's rows and a post's text keep their room beside their
// pictures (ADR-320).

type Target = readonly [label: string, href: string]

// The stack's seed:preview publishes the demo posts, so the Blog is on and
// its link follows Crafts of India; the Blog's own project turns it off and
// reads the lists without it (ADR-271).
const NAV: readonly Target[] = [
  ["New in", "/shop"],
  ["Textiles", "/shop/textiles"],
  ["Home and living", "/shop/home-and-living"],
  ["Art", "/shop/art"],
  ["Jewellery", "/shop/jewellery"],
  ["Crafts of India", "/crafts"],
  ["Blog", "/blog"],
  ["Gifts under ₹1,000", "/shop?price=under-1000"],
]
// The menu heads its crafts with Crafts of India instead of a row for it.
const MENU_NAV = NAV.filter(([label]) => label !== "Crafts of India")
const MENU_HELP: readonly Target[] = [
  ["Help and contact", "/help"],
  ["Delivery and returns", "/policies/delivery-and-returns"],
  ["Cash on delivery", "/policies/cash-on-delivery"],
  ["Where's my order?", "/help#wheres-my-order"],
]
// No Shop column: the kinds of piece are the navigation's (ADR-244).
const FOOTER: Readonly<Record<string, readonly Target[]>> = {
  Help: [...MENU_HELP.slice(1), MENU_HELP[0]!],
  "The stall": [
    ["Crafts of India", "/crafts"],
    ["Blog", "/blog"],
    ["About us", "/about"],
  ],
}
const LEGAL: readonly Target[] = [
  ["Terms of sale", "/policies/terms"],
  ["Privacy", "/privacy"],
  ["Grievance redressal", "/policies/grievance"],
]

const banner = (page: Page) => page.getByRole("banner")
const bagLink = (page: Page) => banner(page).getByRole("link", { name: /^Bag/ })

async function expectTargets(links: Locator, targets: readonly Target[]) {
  await expect(links).toHaveText(targets.map(([label]) => label))
  for (const [index, [label, href]] of targets.entries()) {
    await expect(links.nth(index)).toHaveAccessibleName(label)
    await expect(links.nth(index)).toHaveAttribute("href", href)
  }
}

// Each announcement sentence is a fact the business record holds (ADR-149);
// the journey reads how many show, never the record's numbers. Both show at
// every width: a listing and the empty bag leave free delivery to the bar,
// so a phone sets the second under the first (ADR-244).
async function expectAnnouncement(page: Page, isMobile: boolean) {
  const sentences = page.getByRole("region", { name: "Announcements" }).getByRole("paragraph")
  await expect(sentences).toHaveCount(2)
  for (const sentence of await sentences.all()) await expect(sentence).toHaveText(/\S/)
  const [first, second] = await Promise.all(
    (await sentences.all()).map(async (sentence) => (await sentence.boundingBox())!)
  )
  if (isMobile) expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height - 1)
  else expect(Math.abs(second!.y - first!.y)).toBeLessThan(1)
}

// The bag ends on the header row's right-hand edge (#228): on a phone
// the row's own 12 px, from 768 px the page's margin, which the content and
// the footer share. On the checkout Help takes that place. The row is
// inside the pinned bar across the screen (ADR-253).
async function expectAtRowEdge(page: Page, link: Locator) {
  const edge = await headerRow(page).evaluate((bar) => {
    const row = bar.firstElementChild as HTMLElement
    return row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight)
  })
  const box = await link.boundingBox()
  expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) - edge)).toBeLessThanOrEqual(1)
}
const expectBagAtRowEdge = (page: Page) => expectAtRowEdge(page, bagLink(page))

/** A header icon with no words beside it: a 44 px target, its name its only words. */
async function expectIconAlone(link: Locator) {
  await expect(link).toHaveText("", { useInnerText: true })
  const box = (await link.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(44)
  expect(box.height).toBeGreaterThanOrEqual(44)
}

async function expectMenu(page: Page) {
  const open = banner(page).getByRole("button", { name: "Open menu" })
  await open.click()
  const menu = page.getByRole("dialog", { name: "Menu" })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole("link", { name: "artisankatha, home" })).toBeVisible()
  await expectTargets(menu.getByRole("navigation", { name: "Menu" }).getByRole("link"), MENU_NAV)
  // The account's row heads the menu, over the navigation (ADR-323).
  const signIn = menu.getByRole("link", { name: "Sign in" })
  await expect(signIn).toHaveAttribute("href", "/login")
  const firstRow = menu.getByRole("navigation", { name: "Menu" }).getByRole("link").first()
  expect((await signIn.boundingBox())!.y).toBeLessThan((await firstRow.boundingBox())!.y)
  // The crafts with live pieces under Crafts of India, which links the crafts index. The approved
  // design heads them with a row and names each craft's district, where the old store had a label,
  // "All crafts" and a count (Issue 263).
  const crafts = menu.getByRole("region", { name: "Crafts of India" }).getByRole("link")
  await expect(crafts.first()).toHaveText("Crafts of India")
  await expect(crafts.first()).toHaveAttribute("href", "/crafts")
  expect(await crafts.count()).toBeGreaterThanOrEqual(3)
  await expect(crafts.nth(1)).toHaveAttribute("href", /^\/crafts\/[a-z-]+$/)
  await expectTargets(menu.getByRole("region", { name: "Help" }).getByRole("link"), MENU_HELP)
  await expect(menu.getByText(/^We answer from .+\.$/)).toBeVisible()
  return { menu, open }
}

async function expectShell(page: Page, isMobile: boolean) {
  await expectAnnouncement(page, isMobile)
  const header = banner(page)
  await expect(header.getByRole("link", { name: "artisankatha, home" })).toBeVisible()
  await expect(bagLink(page)).toBeVisible()
  await expectBagAtRowEdge(page)
  // Icons with no words beside them at every width, each named (ADR-252):
  // an empty bag is the outline alone, and the account sits beside it on a
  // phone too (ADR-323).
  await expectIconAlone(bagLink(page))
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login")
  await expectIconAlone(header.getByRole("link", { name: "Sign in" }))

  if (isMobile) {
    await expect(header.getByRole("link", { name: "Search", exact: true })).toBeVisible()
    await expect(header.getByRole("searchbox")).toBeHidden()
    await expect(header.getByRole("link", { name: "Help" })).toBeHidden()
    await expect(header.getByRole("navigation", { name: "Primary" })).toBeHidden()
    const { menu, open } = await expectMenu(page)
    await page.keyboard.press("Escape")
    await expect(menu).toBeHidden()
    await expect(open).toBeFocused()
  } else {
    await expectTargets(header.getByRole("navigation", { name: "Primary" }).getByRole("link"), NAV)
    await expect(header.getByRole("link", { name: "Help" })).toHaveAttribute("href", "/help")
    await expectIconAlone(header.getByRole("link", { name: "Help" }))
    // From 1024 px the header's own field searches. Its placeholder says what
    // a search finds, with no count of the pieces (ADR 0161).
    await expect(header.getByRole("searchbox", { name: "Search the stall" })).toHaveAttribute(
      "placeholder",
      "Search pieces, crafts or districts"
    )
    await expect(header.getByRole("link", { name: "Search", exact: true })).toBeHidden()
    await expect(header.getByRole("button", { name: "Open menu" })).toBeHidden()
  }

  const footer = page.getByRole("contentinfo")
  for (const [group, links] of Object.entries(FOOTER)) {
    await expectTargets(footer.getByRole("navigation", { name: group }).getByRole("link"), links)
  }
  await expect(footer.getByRole("navigation")).toHaveCount(Object.keys(FOOTER).length + 1)
  const signOff = footer.getByText("Phir milenge!")
  await expect(signOff).toBeVisible()
  await expect(signOff).toHaveAttribute("lang", "hi-Latn")
  await expectTargets(footer.getByRole("navigation", { name: "Legal" }).getByRole("link"), LEGAL)
  // The legal row: the seller, the GSTIN and the prices' currency in one
  // line; the blurb already says the stall sends anywhere in India (ADR-244).
  await expect(footer.getByText(/^© \d{4} .+\. GSTIN .+\. Prices in rupees\.$/)).toBeVisible()
  await expect(footer.getByText(/within India only/)).toHaveCount(0)
}

test.skip("slice 70: every route renders inside the shell: the home page", async ({
  page,
  isMobile,
}) => {
  const response = await page.goto("/")
  await expectShell(page, isMobile)
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(
    /^Kantha, unpacked on \d{1,2}\s\p{L}+$/u
  )
  // One of the two self-hosted subset files is preloaded, Bricolage, within
  // 05 §12's three (ADR-139, ADR-242); Kalam swaps in. Next announces it in
  // the page's Link response header, with the build's deployment id as its
  // query, as the stylesheet's @font-face asks for it, so the file is
  // fetched once (ADR-128).
  const preloads = (response?.headers().link ?? "")
    .split(",")
    .filter((hint) => /as="font"/.test(hint))
  expect(preloads).toHaveLength(1)
  expect(preloads.every((hint) => /\.woff2(\?dpl=[0-9a-f]{40})?>/.test(hint))).toBe(true)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test.skip("slice 70: the navigation marks the page it leads to, by its path and its price band", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 768 px the navigation is in the menu, which the menu check reads")
  const nav = banner(page).getByRole("navigation", { name: "Primary" })
  for (const [label, href] of NAV) {
    await page.goto(href)
    await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute(
      "aria-current",
      "page"
    )
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1)
  }
})

// The nav's cells stand midway between the rule above them and their own:
// 12 px from each from 768 px, room for the focus ring in the clipped strip,
// and 8 px from each from 1024 px (ADR-265).
for (const [width, space] of [
  [768, 12],
  [1023, 12],
  [1024, 8],
  [1440, 8],
] as const) {
  test(`the nav row's cells stand ${space} px from each rule at ${width} px`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "below 768 px the navigation is in the menu")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/help")
    // React may swap the row's stand-in links for its streamed ones after the load: a link found
    // before the swap is gone after it, and its box reads null (lesson 68).
    await waitForStreamedSections(page)
    const row = (await headerRow(page).boundingBox())!
    const nav = banner(page).getByRole("navigation", { name: "Primary" })
    const cell = (await nav.getByRole("link").first().boundingBox())!
    const ruleBelow = await nav.evaluate(
      (element) =>
        element.getBoundingClientRect().bottom -
        parseFloat(getComputedStyle(element).borderBottomWidth)
    )
    expect(Math.round(cell.y - (row.y + row.height))).toBe(space)
    expect(Math.round(ruleBelow - (cell.y + cell.height))).toBe(space)
  })
}

// From lesson 52, beside the old navigation cases above, which wait for the Blog's and Help's
// pages: from 768 px the header's row leads to the shop and to each kind of piece, and marks the
// one item whose page is shown, after a load and after a press. The mark moves no item
// (ADR 0056).
test("from 768 px the navigation's row leads to each page it names, marks it, and moves no item", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "below 768 px the navigation is in the menu, which the menu check reads")
  const nav = banner(page).getByRole("navigation", { name: "Primary" })
  const links = nav.getByRole("link")
  // Each item's left edge, read once the page's font is in: its words are narrower before. The
  // cells are found and measured in one step after the wait, as the box checks do: the row stands
  // behind a Suspense boundary, and a cell React swaps out during a wait reads 0 (lesson 61).
  const lefts = async () => {
    await page.evaluate(() => document.fonts.ready)
    return links.evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().left))
  }
  // The old row's items whose pages the store builds: all but the Blog.
  const built = NAV.filter(([label]) => label !== "Blog")
  await page.goto("/")
  await expectTargets(links, built)
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0)
  const atRest = await lefts()

  for (const [label, href] of built) {
    await page.goto(href)
    const item = nav.getByRole("link", { name: label, exact: true })
    await expect(item).toHaveAttribute("aria-current", "page")
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1)
    await expect(item).toHaveCSS("font-weight", "700")
    await expect(item).toHaveCSS("text-decoration-line", "underline")
    expect(await lefts()).toEqual(atRest)
  }
  // A craft's own page is Crafts of India's.
  await page.goto("/crafts/kantha")
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Crafts of India")
  await expectAccessible(page)

  // Every page reads the session, so the server draws the row with the address in hand: the HTML
  // it sends already marks the item, before any script runs.
  const html = await (await page.request.get("/shop/textiles")).text()
  const marked = html.match(/<a\b[^>]*aria-current="page"[^>]*>/g) ?? []
  expect(marked).toHaveLength(1)
  expect(marked[0]).toContain('data-label="Textiles"')

  // A press moves the mark without a new load: the router tells the row its new address.
  await page.goto("/")
  await expectPageHeading(page.getByRole("main"), /\S/)
  await nav.getByRole("link", { name: "Textiles", exact: true }).click()
  await expectPageHeading(page.getByRole("main").filter({ visible: true }), "Textiles")
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Textiles")
  await nav.getByRole("link", { name: "New in", exact: true }).click()
  await expect(nav.locator('[aria-current="page"]')).toHaveText("New in")
})

// The row's place (DESIGN.md, Header): a strip 12 px from each rule with the menu's button beside
// the lockup until 1,024 px, its first word on the column line, and then a centred row 8 px from
// each rule with no menu's button. Below 768 px there is no row. The old cases for these
// distances, above, open Help's page and wait for it.
for (const [width, space, strip] of [
  [768, 12, true],
  [1023, 12, true],
  [1024, 8, false],
  [1440, 8, false],
] as const) {
  test(`at ${width} px the navigation's row stands ${space} px from each rule, ${strip ? "a strip beside the menu's button" : "centred, with no menu's button"}`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the desktop run sets each width itself")
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/")
    // React may swap the row's stand-in links for its streamed ones after the load: a link found
    // before the swap is gone after it, and its box reads null (lesson 68).
    await waitForStreamedSections(page)
    const row = (await headerRow(page).boundingBox())!
    const nav = banner(page).getByRole("navigation", { name: "Primary" })
    const links = nav.getByRole("link")
    const first = (await links.first().boundingBox())!
    const last = (await links.last().boundingBox())!
    const ruleBelow = await nav.evaluate(
      (element) =>
        element.getBoundingClientRect().bottom -
        parseFloat(getComputedStyle(element).borderBottomWidth)
    )
    expect(Math.round(first.y - (row.y + row.height))).toBe(space)
    expect(Math.round(ruleBelow - (first.y + first.height))).toBe(space)
    expect(first.height).toBeGreaterThanOrEqual(44)
    const menu = banner(page).getByRole("button", { name: "Open menu" })
    if (strip) {
      await expect(menu).toBeVisible()
      // The first cell's words, 8 px inside it, start on the page's 32 px column line.
      expect(Math.round(first.x)).toBe(24)
    } else {
      await expect(menu).toBeHidden()
      expect(Math.abs(first.x - (width - (last.x + last.width)))).toBeLessThanOrEqual(1)
    }
    await expectNoOverflow(page)
  })
}

test("the navigation's row is hidden below 768 px, and with enlarged text it scrolls or wraps inside the screen", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the desktop run sets each width itself")
  const nav = banner(page).getByRole("navigation", { name: "Primary" })
  await page.setViewportSize({ width: 767, height: 900 })
  await page.goto("/")
  await expect(nav).toBeHidden()

  // Until 1,024 px the strip scrolls sideways under the page, and focus brings the last item in.
  await page.setViewportSize({ width: 768, height: 900 })
  await enlargeText(page, 200)
  const strip = nav.locator("ul").locator("..")
  expect(await strip.evaluate((box) => box.scrollWidth > box.clientWidth)).toBe(true)
  await expectNoOverflow(page)
  await nav.getByRole("link").last().focus()
  await expect(nav.getByRole("link").last()).toBeInViewport({ ratio: 1 })

  // From 1,024 px the row wraps onto a second centred line instead.
  await page.setViewportSize({ width: 1024, height: 900 })
  expect(await strip.evaluate((box) => box.scrollWidth > box.clientWidth)).toBe(false)
  await expectNoOverflow(page)
})

// The old store's craft rail, New in and then the crafts, headed these pages. The owner's Shop by
// type rail takes its place: item types alone, on the shop and each kind of piece, and never on a
// craft's page, where its tiles would lead away from the craft (Issue 262).
test("the Shop by type rail heads the shop and each kind of piece, with the one type that filters the shop marked", async ({
  page,
}) => {
  const rail = page.getByRole("main").getByRole("navigation", { name: "Shop by type" })
  await page.goto("/shop?type=saree")
  await expect(rail.getByRole("link", { name: "Saree" })).toHaveAttribute("aria-current", "page")
  await expect(rail.locator('[aria-current="page"]')).toHaveCount(1)
  expect(await rail.getByRole("link").count()).toBeGreaterThanOrEqual(3)
  await expect(rail.getByRole("link", { name: "New in" })).toHaveCount(0)
  await expectNoOverflow(page)

  for (const path of ["/shop", "/shop/textiles", "/shop/textiles?type=saree"]) {
    await page.goto(path)
    await expect(rail.getByRole("link", { name: "Saree" })).toHaveAttribute(
      "href",
      "/shop?type=saree"
    )
    await expect(rail.locator('[aria-current="page"]')).toHaveCount(0)
    await expectNoOverflow(page)
  }

  for (const path of ["/crafts", "/crafts/kantha"]) {
    await page.goto(path)
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible()
    await expect(rail).toHaveCount(0)
  }
})

test("the Shop by type rail heads the search page, its start included", async ({ page }) => {
  const rail = page.getByRole("main").getByRole("navigation", { name: "Shop by type" })
  for (const path of ["/search", "/search?q=kantha"]) {
    await page.goto(path)
    await expect(rail.getByRole("link", { name: "Saree" })).toHaveAttribute(
      "href",
      "/shop?type=saree"
    )
    await expect(rail.locator('[aria-current="page"]')).toHaveCount(0)
    await expectNoOverflow(page)
  }
})

test.skip("slice 70: at 768 px the tablet header shows, the menu opens and closes, and search opens the search page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto("/")
  const header = banner(page)
  await expectAnnouncement(page, false)
  // One row up to 1023 px: search is the phone's icon, a link to the search
  // page, and the field waits for 1024 px (ADR-255).
  await expect(header.getByRole("link", { name: "Search", exact: true })).toBeVisible()
  await expect(header.getByRole("searchbox")).toBeHidden()
  await expect(header.getByRole("link", { name: "Help" })).toBeVisible()
  await expectTargets(header.getByRole("navigation", { name: "Primary" }).getByRole("link"), NAV)
  await expectBagAtRowEdge(page)
  for (const link of [
    header.getByRole("link", { name: "Search", exact: true }),
    header.getByRole("link", { name: "Help" }),
    header.getByRole("link", { name: "Sign in" }),
    bagLink(page),
  ]) {
    await expectIconAlone(link)
  }
  const { menu, open } = await expectMenu(page)
  await menu.getByRole("button", { name: "Close menu" }).click()
  await expect(menu).toBeHidden()
  await expect(open).toBeFocused()
  await expectNoOverflow(page)
  await expectAccessible(page)

  for (const path of ["/shop", "/crafts/kantha"]) {
    await page.goto(path)
    await expectNoOverflow(page)
  }

  // The search icon opens the search page under the header, its own field
  // focused on arrival; the search start covers a phone's screen alone.
  await header.getByRole("link", { name: "Search", exact: true }).click()
  await expect(page).toHaveURL(/\/search$/)
  await expect(page.getByRole("main").getByRole("search").getByRole("searchbox")).toBeFocused()
  await expect(header.getByRole("link", { name: "artisankatha, home" })).toBeVisible()
})

// Reduced motion (05 §5.4): every slide becomes a fade in its final place.
// The menu's opening is slowed a hundredfold through Chromium's animation
// domain and read at its first frame: it starts off to the side, unless the
// shopper asked for less motion, when it starts where it rests. This store's
// drawer moves with the CSS translate property, so the frame reads translate,
// where the old store's keyframes moved transform (ADR 0043).
async function menuAtItsFirstFrame(page: Page): Promise<string> {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto("/")
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Animation.enable")
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.01 })
  await banner(page).getByRole("button", { name: "Open menu" }).click()
  const menu = page.getByRole("dialog", { name: "Menu" })
  await menu.waitFor({ state: "attached" })
  return menu.evaluate((element) => {
    const [opening] = element.getAnimations()
    if (!opening) throw new Error("the menu opened without an animation")
    opening.pause()
    opening.currentTime = 0
    return getComputedStyle(element).translate
  })
}

const AT_REST = /^(none|0px)$/

test("the menu slides in from the side", async ({ page }) => {
  expect(await menuAtItsFirstFrame(page)).not.toMatch(AT_REST)
})

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" })

  test("the menu fades in where it rests instead of sliding", async ({ page }) => {
    expect(await menuAtItsFirstFrame(page)).toMatch(AT_REST)
  })
})

// Enlarged text (WCAG 2.2 1.4.4; ADR-182, ADR-190): with the root font size
// raised (`enlargeText`, checks.ts), nothing runs past the screen, and each
// box drawn in the main content holds its text (`expectTextInsideBoxes`).
// At 1024 px the header's row wraps rather than squeezing the lockup under
// the field, so the lockup's words stay inside its own box; the navigation
// wraps onto further lines with every item on screen; and the footer's link
// columns stack under the brand column.
test.skip("slice 70: at 1024 px with enlarged text, the header and the footer wrap inside the screen", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the phone's run reads 360 px below")
  const width = 1024
  await page.setViewportSize({ width, height: 800 })
  const header = banner(page)
  const links = header.getByRole("navigation", { name: "Primary" }).getByRole("link")
  for (const percent of [150, 200]) {
    await page.goto("/shop")
    await waitForStreamedSections(page)
    await enlargeText(page, percent)
    await expectNoOverflow(page)
    const lockup = header.getByRole("link", { name: "artisankatha, home" })
    expect(await lockup.evaluate((link) => link.scrollWidth - link.clientWidth)).toBe(0)
    await expect(links).toHaveCount(NAV.length)
    for (const link of await links.all()) {
      const box = (await link.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
    }
  }
})

// The header's top row, pinned (05 §7.22; ADR-253). At the top of a page it
// stands under the announcement bar as before, on opaque cotton over a 1px
// jute rule at every width. Scrolled halfway, its top is the screen's top,
// and the announcement bar and, from 768 px, the navigation have scrolled
// away above its foot; the root keeps the row's height and 16 px free at the
// top of the screen, so a focused control is brought into view under it.
const JUTE = "rgb(228, 213, 188)"
const COTTON = "rgb(255, 251, 244)"
const PIECE = "/products/yellow-floral-stripe-saree"

async function scrollHalfway(page: Page) {
  await page.evaluate(() =>
    window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) / 2)
  )
}

test("the header's top row is pinned to the top of the screen as a listing, a piece and the account's orders scroll", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the desktop run reads a phone's, a tablet's and the desktop's widths")
  await signInCiShopper(page.context())
  const row = headerRow(page)
  const announcement = page.getByRole("region", { name: "Announcements" })
  const nav = banner(page).getByRole("navigation", { name: "Primary" })
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const path of ["/shop", PIECE, "/account"]) {
      await test.step(`${path} at ${width} px`, async () => {
        await page.goto(path)
        await waitForStreamedSections(page)
        const atTop = (await row.boundingBox())!
        const bar = (await announcement.boundingBox())!
        expect(atTop.y).toBeCloseTo(bar.y + bar.height, 0)
        await expect(row).toHaveCSS("position", "sticky")
        await expect(row).toHaveCSS("border-bottom", `1px solid ${JUTE}`)
        await expect(row).toHaveCSS("background-color", COTTON)

        await scrollHalfway(page)
        await expect.poll(async () => (await row.boundingBox())!.y).toBe(0)
        const pinned = (await row.boundingBox())!
        expect(pinned.height).toBeCloseTo(atTop.height, 0)
        const gone = (await announcement.boundingBox())!
        expect(gone.y + gone.height).toBeLessThanOrEqual(0)
        if (width >= 768) {
          const strip = (await nav.boundingBox())!
          expect(strip.y + strip.height).toBeLessThanOrEqual(pinned.height + 0.5)
        }
        expect(await scrollPaddingTop(page)).toBe(`${Math.round(pinned.height) + 16}px`)
        await expectNoOverflow(page)
      })
    }
    await expectAccessible(page)
  }
})

// The row is pinned only while it keeps the lines it is drawn with and the
// screen is at least 30 em tall, both read in the root's em, so enlarged
// text raises them (ADR-253). With the text at 200 % on a 360 × 740 phone,
// at 150 % in a 1,024 px window, where the row wraps (ADR-182), and on a
// 740 × 360 phone on its side, the header scrolls with the page and the root
// keeps its 1 em alone at the top. At 125 % on a 390 × 844 phone the row
// keeps its one line and stays pinned, its room grown with the text (its
// need below 768 px is 17 em with the account in it, ADR-323).
test("the header scrolls with the page where its row cannot keep its lines or the screen is short", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the desktop run sets each screen itself")
  const row = headerRow(page)
  for (const { width, height, percent, pinned } of [
    { width: 360, height: 740, percent: 200, pinned: false },
    { width: 1024, height: 768, percent: 150, pinned: false },
    { width: 740, height: 360, percent: 100, pinned: false },
    { width: 390, height: 844, percent: 125, pinned: true },
  ]) {
    await test.step(`${width} × ${height} at ${percent} %`, async () => {
      await page.setViewportSize({ width, height })
      await page.goto("/shop")
      await waitForStreamedSections(page)
      await enlargeText(page, percent)
      await scrollHalfway(page)
      const box = (await row.boundingBox())!
      const em = (16 * percent) / 100
      if (pinned) {
        expect(box.y).toBe(0)
        expect(await scrollPaddingTop(page)).toBe(`${Math.round(box.height) + em}px`)
      } else {
        expect(box.y + box.height).toBeLessThanOrEqual(0)
        expect(await scrollPaddingTop(page)).toBe(`${em}px`)
      }
      await expectNoOverflow(page)
    })
  }
})

/** The row's room and the width of each of its words, for the message of a row that breaks. */
const rowWords = (row: Locator) =>
  row.evaluate((element) => {
    const line = element.firstElementChild!
    const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    const words: string[] = []
    while (texts.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(texts.currentNode)
      const { width } = range.getBoundingClientRect()
      if (width > 1) words.push(`${texts.currentNode.textContent} ${width.toFixed(1)}`)
    }
    const { paddingLeft, paddingRight } = getComputedStyle(line)
    const room = line.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
    return `the row's ${room.toFixed(1)} px hold: ${words.join(", ")}`
  })

// The gate's widths are the row's measured needs with about an em to spare
// (05 §6.1, ADR-253), so at the largest text size each still pins, the row
// keeps the lines it is drawn with: pinned, its height is the room the root
// keeps for it. A part added to the row without its need raised fails here,
// on the full row and on the checkout's reduced one, each just inside its
// need on a screen tall enough.
test("at the largest text size the gate pins it at, the row keeps the lines it is drawn with", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the desktop run sets each screen itself")
  // This store's checkout sends a shopper with an empty bag to the bag, so a piece is in it (ADR 0158).
  await checkoutFrom(page, "/products/sky-blue-floral-diary")
  const row = headerRow(page)
  for (const { path, width, needs } of [
    { path: "/shop", width: 360, needs: 17 },
    { path: "/shop", width: 768, needs: 31.5 },
    { path: "/shop", width: 1024, needs: 46 },
    { path: "/shop", width: 1440, needs: 49 },
    { path: "/checkout", width: 768, needs: 39 },
    { path: "/checkout", width: 1024, needs: 41 },
    { path: "/checkout", width: 1440, needs: 44 },
  ]) {
    // Just inside the need: 0.1 % below the size at which the width meets it.
    const percent = Math.floor((width / (needs * 16)) * 1000 - 1) / 10
    await test.step(`${path} at ${width} px and ${percent} %`, async () => {
      await page.setViewportSize({ width, height: 1200 })
      await page.goto(path)
      await waitForStreamedSections(page)
      await enlargeText(page, percent)
      await scrollHalfway(page)
      const box = (await row.boundingBox())!
      expect(box.y).toBe(0)
      const em = (16 * percent) / 100
      expect
        .soft(parseFloat(await scrollPaddingTop(page)), await rowWords(row))
        .toBeCloseTo(box.height + em, 0)
    })
  }
})

// Opening an overlay leaves the pinned row where it was (ADR-253): the menu,
// the filter and sort sheets and the lightbox's dialog open over a scrolled
// page with the row drawn in its place under their scrim. The bag journey
// reads the bag drawer the same way.
test("opening the menu, the filter and sort sheets or the lightbox leaves the pinned row where it was", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the sheets are a phone's, and the menu is below 1,024 px")
  const main = page.getByRole("main")
  await page.goto("/shop")
  await waitForStreamedSections(page)
  await scrollHalfway(page)
  const overlays: [Locator, Locator][] = [
    [
      banner(page).getByRole("button", { name: "Open menu" }),
      page.getByRole("dialog", { name: "Menu" }),
    ],
    [filtersButton(main), filterSheet(page)],
    [sortButton(main), page.getByRole("dialog", { name: "Sort" })],
  ]
  for (const [control, overlay] of overlays) {
    await openOverPinnedRow(page, control, overlay)
    await page.keyboard.press("Escape")
    await expect(overlay).toBeHidden()
  }
  await page.goto(PIECE)
  await waitForStreamedSections(page)
  await openOverPinnedRow(
    page,
    main.getByRole("button", { name: "View larger", exact: true }),
    page.getByRole("dialog", { name: "Yellow Floral Stripe Saree" })
  )
})

// Focus is never behind the pinned row (WCAG 2.2 2.4.11; ADR-253): the root's
// top scroll padding keeps the row's height free, so a keyboard walk through
// a listing, a piece's page and the account's orders brings each control into
// view under the row, at the default size and with the text enlarged, on the
// desktop and on a phone, where a piece's buy bar covers the foot too. The
// bag and the checkout are the bag journey's walks.
test("no focused control is entirely behind the pinned row on a listing, a piece's page and the account's orders", async ({
  page,
  isMobile,
}) => {
  await signInCiShopper(page.context())
  for (const path of ["/shop", PIECE, "/account"]) {
    for (const percent of [100, 150, 200]) {
      await test.step(`${path} at ${percent} %`, async () => {
        await page.goto(path)
        await waitForStreamedSections(page)
        await enlargeText(page, percent)
        const bar = page.locator("[data-buy-bar]").filter({ visible: true })
        await expectFocusNeverBehindBar(page, isMobile && path === PIECE ? bar : undefined)
      })
    }
  }
})

// A demo post, its head and its More posts (#599).
const BLOG_POST = "/blog/kantha-began-with-worn-out-saris"

// Each page's own content at 150 and 200 %, at 768 and 1024 px on the
// desktop run and at 360 and 390 px on the phone's (#275, ADR-190): a long
// word in a heading or a craft's name breaks, the plate's actions wrap, a
// phone's toolbar pills take a row each, a fact's value goes
// under its term, a card's side padding on a phone stays near its default,
// and Help's channel cards drop to fewer across. The basket's title
// holds "Multicolour", wider than a phone in text-h1 at 200 %. A policy's
// prose goes under the policy menu at 1024 px, a delivery fee under its
// label on a phone, and a long link, such as the grievance policy's
// consumerhelpline.gov.in, breaks; the empty bag's button and link wrap
// their words, in the bag page's empty state and the checkout's (#288,
// ADR-191). The rows of "From the blog", on the home and at a craft page's
// end, keep each cover its width in px and set the words under it when they
// cannot have 7rem beside it (#580, ADR-317). The Blog's feature and a
// post's head keep their cover its width in px, and set it under the words
// when they cannot have 8rem beside it (#599, ADR-319); the post ends with
// More posts, in those rows. A closed disclosure's content takes no room, so
// each test opens every one in the main content first: a piece's seller
// details, Help's questions, the policy menu's disclosure.
const ENLARGED_PAGES = [
  "/",
  PIECE,
  "/products/multicolour-striped-lidded-basket",
  "/shop",
  "/crafts",
  "/crafts/kantha",
  "/blog",
  BLOG_POST,
  "/help",
  "/about",
  "/no-such-page",
  "/policies/delivery-and-returns",
  "/policies/cash-on-delivery",
  "/policies/terms",
  "/policies/grievance",
  "/privacy",
  "/bag",
  "/checkout",
]

for (const path of ENLARGED_PAGES) {
  test.skip(`slice 70: ${path} keeps its content inside the screen with the text enlarged`, async ({
    page,
    isMobile,
  }) => {
    // Checking out needs an account (TMA.8, ADR-226): the checkout is the CI test customer's.
    if (path === "/checkout") await signInCiShopper(page.context())
    for (const width of isMobile ? [360, 390] : [768, 1024]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(path)
      await waitForStreamedSections(page)
      await page.getByRole("main").evaluate((main) => {
        for (const disclosure of main.querySelectorAll("details")) disclosure.open = true
      })
      for (const percent of [150, 200]) {
        await test.step(`${width} px at ${percent} %`, async () => {
          await enlargeText(page, percent)
          await expectNoOverflow(page)
          await expectTextInsideBoxes(page)
        })
      }
    }
  })
}

// The Blog's head with the text enlarged (#599, ADR-319): every line of the
// feature's or the post's title and summary inside its own box, and none
// over the cover, which stands beside the words or under them. The head
// draws no fill or edge round its words, so the box check above cannot see
// a title squeezed beside a cover that grew with the text.
async function expectHeadWordsOffCover(head: Locator) {
  const found = await head.evaluate((element) => {
    const title = element.querySelector("h1, h2")!
    const cover = element.querySelector("img")!.parentElement!.getBoundingClientRect()
    const found: string[] = []
    for (const words of [title, title.nextElementSibling!]) {
      const own = words.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(words)
      for (const line of range.getClientRects()) {
        const outside = line.left < own.left - 0.5 || line.right > own.right + 0.5
        const over =
          line.right > cover.left &&
          line.left < cover.right &&
          line.bottom > cover.top &&
          line.top < cover.bottom
        if (outside || over) {
          found.push(
            `"${words.textContent?.slice(0, 24)}" ${outside ? "outside its box" : "over the cover"}`
          )
          break
        }
      }
    }
    return found
  })
  expect(found).toEqual([])
}

for (const path of ["/blog", BLOG_POST]) {
  test.skip(`slice 70: ${path} keeps its head's words clear of its cover with the text enlarged`, async ({
    page,
    isMobile,
  }) => {
    const main = page.getByRole("main")
    const head = path === BLOG_POST ? main.locator("header") : main.locator("article").first()
    for (const width of isMobile ? [360, 390] : [768, 1024]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(path)
      await waitForStreamedSections(page)
      for (const percent of [150, 200]) {
        await test.step(`${width} px at ${percent} %`, async () => {
          await enlargeText(page, percent)
          await expectHeadWordsOffCover(head)
        })
      }
    }
  })
}

// The Blog's rows and a post's text with the text enlarged (#607, ADR-320):
// each block of words keeps its basis in rem beside a picture, or every px
// to its article's right edge when the picture goes under it, and every
// line inside its own box. An index row's title keeps 7rem beside its
// cover; a post's text, its headings, its share row and its sources keep
// 20rem beside the margin column, whether or not the column holds a
// photograph. Neither draws a fill or an edge round its words, and a word
// or two to a line still fits its box, so the box check above cannot see
// the words squeezed beside a picture or a column that grew with the text.
async function expectWordsRoom(blocks: Locator, basis: number) {
  const squeezed = await blocks.evaluateAll((elements, basis) => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    const found: string[] = []
    for (const words of elements) {
      const own = words.getBoundingClientRect()
      const needs = Math.min(
        basis * rem,
        words.closest("article")!.getBoundingClientRect().right - own.left
      )
      const range = document.createRange()
      range.selectNodeContents(words)
      const outside = [...range.getClientRects()].some(
        (line) => line.left < own.left - 0.5 || line.right > own.right + 0.5
      )
      if (own.width < needs - 0.5 || outside) {
        found.push(
          `"${words.textContent?.slice(0, 24)}" ${outside ? "outside its box" : `${Math.round(own.width)} of ${Math.round(needs)} px`}`
        )
      }
    }
    return found
  }, basis)
  expect(squeezed).toEqual([])
}

// The index's rows, the posts after the feature; and the words of a post's
// own article after its head, in a post with no photograph in its body and
// in one whose sections place two in the margin column.
const POST_WORDS = ":scope > div > article > div :is(p, h2, h3)"
const WORDS_ROOM = [
  ["/blog", "article + div article h2", 7],
  [BLOG_POST, POST_WORDS, 20],
  ["/blog/how-a-dokra-figure-is-cast", POST_WORDS, 20],
] as const

for (const [path, words, basis] of WORDS_ROOM) {
  test.skip(`slice 70: ${path} keeps its words their room beside its pictures with the text enlarged`, async ({
    page,
    isMobile,
  }) => {
    const blocks = page.getByRole("main").locator(words)
    for (const width of isMobile ? [360, 390] : [768, 1024]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(path)
      await waitForStreamedSections(page)
      for (const percent of [150, 200]) {
        await test.step(`${width} px at ${percent} %`, async () => {
          await enlargeText(page, percent)
          await expectWordsRoom(blocks, basis)
        })
      }
    }
  })
}

// A craft's native-script name shows on its own page alone, drawn in the
// device's own face for the script (05 §3.3, §3.7; ADR-242): the store
// declares no face that covers Bengali, and the page fetches its two font
// files at most, Bricolage and the chalk aside's Kalam.
test("a craft page draws its native name in the device's own face, fetching no Bengali file", async ({
  page,
}) => {
  const fonts: string[] = []
  page.on("response", (response) => {
    if (response.request().resourceType() === "font") fonts.push(response.url())
  })
  await page.goto("/crafts/kantha")
  const title = page.getByRole("main").getByRole("heading", { level: 1 })
  await expect(title.locator('[lang="bn"]')).toHaveText("কাঁথা")
  await page.evaluate(() => document.fonts.ready)
  const bengaliFaces = await page.evaluate(() => {
    const ranges: string[] = []
    document.fonts.forEach((face) => {
      if (/U\+0?9[89A-F]/i.test(face.unicodeRange)) ranges.push(face.unicodeRange)
    })
    return ranges
  })
  expect(bengaliFaces).toEqual([])
  expect(fonts.length).toBeLessThanOrEqual(2)
})

// The lockup (05 §7.39; ADR-242): below 768 px the header, the menu and the
// footer show the mark alone, the link still named for the store and at
// least 44 px square; from 768 px the wordmark stands beside the mark.
test("the lockup is the mark alone below 768 px and gains the wordmark from 768 px", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the desktop run sets each width itself")
  const wordmarks = page.getByText("artisankatha", { exact: true })
  const homeLinks = page.getByRole("link", { name: "artisankatha, home" })
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto("/")
    await expect(homeLinks.filter({ visible: true })).toHaveCount(2)
    const visibleWordmarks = wordmarks.filter({ visible: true })
    if (width < 768) {
      await expect(visibleWordmarks).toHaveCount(0)
      for (const link of await homeLinks.filter({ visible: true }).all()) {
        const box = (await link.boundingBox())!
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
      }
    } else {
      await expect(visibleWordmarks).toHaveCount(2)
    }
    if (width < 1024) {
      await banner(page).getByRole("button", { name: "Open menu" }).click()
      const menu = page.getByRole("dialog", { name: "Menu" })
      await expect(menu.getByRole("link", { name: "artisankatha, home" })).toBeVisible()
      await expect(menu.getByText("artisankatha", { exact: true })).toBeVisible({
        visible: width >= 768,
      })
      await page.keyboard.press("Escape")
      await expect(menu).toBeHidden()
    }
  }
})

// Not found (05 §8.16; boards 4.21, 5.17, 6.25): "Arre!" on the store's one
// sticker, under the words on a phone and beside the heading at 1280;
// the counted search field, which sends q to the search page; New in,
// Crafts of India and Help; the four kinds as pills on a phone only; and
// "Just in at the stall", four cards at 1280 and two at 360.
test.skip("slice 70: a missing path shows the not-found page inside the shell, with ways on and the newest pieces", async ({
  page,
  isMobile,
}) => {
  const response = await page.goto("/no-such-page")
  expect(response?.status()).toBe(404)
  await expectShell(page, isMobile)
  const main = page.getByRole("main")
  const heading = main.getByRole("heading", { level: 1 })
  await expect(heading).toHaveText(NOT_FOUND_HEADING)

  const sticker = main.getByText("Arre!", { exact: true })
  await expect(sticker).toHaveAttribute("lang", "hi-Latn")
  await expect(sticker).toHaveCSS("box-shadow", /3px 4px 0px/)
  const kinds = main.getByRole("navigation", { name: "Or browse by kind" })
  const [stickerBox, headingBox] = [await sticker.boundingBox(), await heading.boundingBox()]
  if (isMobile) {
    const kindsBox = await kinds.boundingBox()
    expect(stickerBox!.y).toBeGreaterThan(kindsBox!.y + kindsBox!.height)
  } else {
    expect(stickerBox!.x).toBeGreaterThan(headingBox!.x + headingBox!.width)
    expect(stickerBox!.y).toBeLessThan(headingBox!.y + headingBox!.height)
  }

  const search = main.getByRole("search", { name: "Search the stall" })
  const field = search.getByRole("searchbox", { name: "Search the stall" })
  await expect(field).toHaveAttribute("placeholder", "Search pieces, crafts or districts")
  await expect(search.getByRole("button", { name: "Search" })).toBeVisible({ visible: !isMobile })
  await expectTargets(main.getByRole("list").first().getByRole("link"), [
    ["New in", "/shop"],
    ["Crafts of India", "/crafts"],
    ["Help and contact", "/help"],
  ])
  if (isMobile) await expectTargets(kinds.getByRole("link"), NAV.slice(1, 5))
  else await expect(kinds).toBeHidden()

  const justIn = main.getByRole("region", { name: "Just in at the stall" })
  await expect(justIn.getByRole("heading", { level: 3 })).toHaveCount(isMobile ? 2 : 4)
  await expectCardsPerRow(justIn.getByRole("article"), isMobile ? 2 : 4)
  await expectNoOverflow(page)
  await expectAccessible(page)

  await field.fill("kantha")
  await field.press("Enter")
  await expect(page).toHaveURL(/\/search\?q=kantha$/)
})

// The store's own case until slice 70's above: the not-found page's ways on that this store has
// today. The sticker joins with its slice.
test("a missing path offers New in, Crafts of India and Help, the kinds on a phone and the newest pieces, whose photographs no other page asks for", async ({
  page,
  isMobile,
}) => {
  const response = await page.goto("/no-such-page")
  expect(response?.status()).toBe(404)
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(NOT_FOUND_HEADING)
  await expect(main.getByText("Start from one of these.", { exact: false })).toBeVisible()
  await expectTargets(main.getByRole("list").first().getByRole("link"), [
    ["New in", "/shop"],
    ["Crafts of India", "/crafts"],
    ["Help and contact", "/help"],
  ])
  const kinds = main.getByRole("navigation", { name: "Or browse by kind" })
  if (isMobile) await expectTargets(kinds.getByRole("link"), NAV.slice(1, 5))
  else await expect(kinds).toBeHidden()

  // Two by two on a phone and one row of five from 1,024 px (ADR 0181), and no link of its own: New
  // in above already leads to the newest pieces.
  const justIn = main.getByRole("region", { name: "Just in at the stall" })
  await expect(justIn.getByRole("heading", { level: 3 })).toHaveCount(isMobile ? 4 : 5)
  await expectCardsPerRow(justIn.getByRole("article"), isMobile ? 2 : 5)
  await expect(justIn.getByRole("link", { name: "See everything new" })).toHaveCount(0)
  // The first two cards load their photographs at once, at low priority. The others wait: on a
  // phone they are below the first screen, and the fifth, which a phone hides, is never fetched.
  const photos = justIn.locator("img")
  for (const [index, photo] of (await photos.all()).entries()) {
    await expect(photo).toHaveAttribute("loading", index < 2 ? "eager" : "lazy")
    if (index < 2) await expect(photo).toHaveAttribute("fetchpriority", "low")
    else await expect(photo).not.toHaveAttribute("fetchpriority")
  }
  await justIn.scrollIntoViewIfNeeded()
  const loaded = () =>
    photos.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalWidth > 0))
  await expect.poll(loaded).toEqual([true, true, true, true, !isMobile])
  await expectNoOverflow(page)
  await expectAccessible(page)

  // Every page's answer carries the not-found page, and React preloads each photograph in it that
  // loads at once above low priority. Sign in shows no photograph, so it asks for none.
  await page.goto("/login")
  await waitForStreamedSections(page)
  await expect(page.locator('link[rel="preload"][as="image"]')).toHaveCount(0)
})

test("on the checkout the reduced header ends on the right-hand edge, with the way back before the lockup on a phone", async ({
  page,
  isMobile,
}) => {
  await signInCiShopper(page.context())
  // Our checkout needs something to buy: an empty bag goes to the bag's page.
  await page.goto("/products/sky-blue-floral-diary")
  await page
    .getByRole("main")
    .getByRole("button", { name: /^Add to bag/ })
    .first()
    .click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
  await page.goto("/checkout")
  const header = banner(page)
  // The phone's arrow and the words from 768px share the name; one shows at a time.
  const back = header.getByRole("link", { name: "Back to bag" }).filter({ visible: true })
  await expect(back).toBeVisible()
  await expect(header.getByText("Secure checkout")).toBeAttached()
  // The account gives way with the bag, at every width (ADR-323).
  await expect(bagLink(page)).toBeHidden()
  await expect(header.getByRole("link", { name: "Account", exact: true })).toBeHidden()
  await expect(page.getByRole("region", { name: "Announcements" })).toBeHidden()
  // From 768 px "Back to bag" stands where the bag does, after Help (05
  // §8.9); on a phone it is the arrow before the lockup, and Help ends the row.
  await expectAtRowEdge(page, isMobile ? header.getByRole("link", { name: "Help" }) : back)
  // The reduced header keeps its words where the rest of the header has
  // none (ADR-252): Help, and from 768 px "Secure checkout" and "Back to bag".
  await expect(header.getByRole("link", { name: "Help" })).toHaveText("Help", {
    useInnerText: true,
  })
  if (isMobile) {
    const home = header.getByRole("link", { name: "artisankatha, home" })
    expect((await back.boundingBox())!.x).toBeLessThan((await home.boundingBox())!.x)
  } else {
    await expect(header.getByText("Secure checkout")).toBeVisible()
    await expect(back).toHaveText("Back to bag", { useInnerText: true })
  }
})

// Signed in (04 E.4.9; ADR-252, ADR-323): at every width the account link
// is the neem disc with the first letter of the shopper's first name, the CI
// test customer's "Test", named "Account", in the box the signed-out outline
// takes, so neither it nor the bag moves when the session is read. On a
// phone the menu's first row is the account too.
test("signed in, the account link shows the shopper's initial where Sign in stood", async ({
  page,
  isMobile,
}) => {
  const header = banner(page)
  await page.goto("/")
  await waitForStreamedSections(page)
  const signIn = header.getByRole("link", { name: "Sign in" })
  const signedOut = await signIn.boundingBox()
  const bagBefore = await bagLink(page).boundingBox()

  await signInCiShopper(page.context())
  await page.goto("/")
  await waitForStreamedSections(page)
  const account = header.getByRole("link", { name: "Account", exact: true })
  await expect(account).toHaveAttribute("href", "/account")
  await expect(account).toHaveText("T", { useInnerText: true })
  await expect(signIn).toHaveCount(0)
  expect(await account.boundingBox()).toEqual(signedOut)
  if (isMobile) {
    await header.getByRole("button", { name: "Open menu" }).click()
    // The menu's first row greets the shopper: the initial and the first
    // name over what the account holds (ADR-323).
    const menu = page.getByRole("dialog", { name: "Menu" })
    const row = menu.getByRole("link", { name: /^Test\s*Your orders, addresses and details$/ })
    await expect(row).toHaveAttribute("href", "/account")
    await expect(row).toHaveText(/^T\s*Test\s*Your orders, addresses and details$/, {
      useInnerText: true,
    })
    await expect(menu.getByRole("link", { name: "Sign in" })).toHaveCount(0)
    await page.keyboard.press("Escape")
  }
  expect(await bagLink(page).boundingBox()).toEqual(bagBefore)
  if (!isMobile) {
    // From 768 px the tablet's row shows the initial too.
    await page.setViewportSize({ width: 768, height: 1024 })
    await expect(account).toHaveText("T", { useInnerText: true })
    const box = (await account.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    await page.setViewportSize({ width: 1280, height: 800 })
  }
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("the skip link is the first focusable element and reaches the content", async ({ page }) => {
  await page.goto("/")
  await page.keyboard.press("Tab")
  const skip = page.getByRole("link", { name: "Skip to content" })
  await expect(skip).toBeFocused()
  await expect(skip).toBeVisible()
  await skip.press("Enter")
  await expect(page).toHaveURL(/#content$/)
})

test("the header search submits a GET to /search", async ({ page, isMobile }) => {
  test.skip(isMobile, "below 1024 px search is a link to /search")
  await page.goto("/")
  await banner(page).getByRole("searchbox", { name: "Search the stall" }).fill("kantha")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/search\?q=kantha$/)
})

// From lesson 42, after the old expectMenu above, which waits for the menu's
// crafts, Help and hours: below 1,024 px the menu opens over the page with the
// account's row over its rows, keeps the focus inside, closes on Escape and
// gives the focus back to its button; a row leads to its page and closes the
// menu, and on that page the row is marked as the page shown (ADR 0042).
test("below 1,024 px the menu leads to the shop, each kind of piece and the gifts, gives the focus back, and marks the page shown", async ({
  page,
  isMobile,
}) => {
  await page.goto("/")
  const open = banner(page).getByRole("button", { name: "Open menu" })
  if (!isMobile) {
    // A laptop has no menu. A tablet's 768 px has one.
    await expect(open).toBeHidden()
    await page.setViewportSize({ width: 768, height: 1024 })
  }
  await open.click()
  const menu = page.getByRole("dialog", { name: "Menu" })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole("link", { name: "artisankatha, home" })).toBeVisible()
  const rows = menu.getByRole("navigation", { name: "Menu" }).getByRole("link")
  // The old menu's rows whose pages the store builds: all but the Blog.
  const built = MENU_NAV.filter(([label]) => label !== "Blog")
  await expectTargets(rows, built)
  await expect(rows.first()).not.toHaveAttribute("aria-current")
  const signIn = menu.getByRole("link", { name: "Sign in" })
  await expect(signIn).toHaveAttribute("href", "/login")
  expect((await signIn.boundingBox())!.y).toBeLessThan((await rows.first().boundingBox())!.y)
  await expectAccessible(page)
  // Past the last row, Base UI's guard sends the focus back to the first, a moment after the press.
  const stops = await menu.getByRole("link").count()
  for (let press = 0; press < stops + 3; press++) {
    await page.keyboard.press("Tab")
    await expect
      .poll(() => menu.evaluate((dialog) => dialog.contains(document.activeElement)))
      .toBe(true)
  }
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
  await expect(open).toBeFocused()

  await open.click()
  await rows.first().click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("All pieces")
  await expect(menu).toBeHidden()
  await open.click()
  await expect(rows.first()).toHaveAttribute("aria-current", "page")

  // A kind of piece's row leads to its category's page, headed by the row's words (ADR 0055). The
  // gifts' row leads to the shop with the lowest band ticked (ADR 0063). On each page its row is
  // the one marked.
  for (const [label] of built.slice(1)) {
    const row = rows.and(menu.getByRole("link", { name: label, exact: true }))
    await row.click()
    await expectPageHeading(
      page.getByRole("main"),
      label === "Gifts under ₹1,000" ? "All pieces" : label
    )
    await expect(menu).toBeHidden()
    await open.click()
    await expect(row).toHaveAttribute("aria-current", "page")
    await expect(menu.locator('[aria-current="page"]')).toHaveCount(1)
  }
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
})

// The menu's crafts (DESIGN.md, Craft tiles; Issue 263): Crafts of India over a row for each craft
// with pieces for sale, most sold first. Nobody buys a craft's pieces while this runs but Kantha's,
// which lead anyway.
test("below 1,024 px the menu lists the crafts under Crafts of India, and fetches their photographs only once it opens", async ({
  page,
  isMobile,
}) => {
  if (!isMobile) await page.setViewportSize({ width: 768, height: 1024 })
  const asked: string[] = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/_next/image") asked.push(request.url())
  })
  // Sign in shows no photograph of its own.
  await page.goto("/login", { waitUntil: "networkidle" })
  expect(asked).toEqual([])
  const open = banner(page).getByRole("button", { name: "Open menu" })
  await open.click()
  const menu = page.getByRole("dialog", { name: "Menu" })
  const crafts = menu.getByRole("region", { name: "Crafts of India" })
  const rows = crafts.getByRole("link")
  await expect(rows).toHaveText([
    "Crafts of India",
    "KanthaBirbhum",
    "SabaiJhargram",
    "PattachitraPaschim Medinipur",
    "DokraBankura",
    "Chhau mask makingPurulia",
  ])
  expect(await rows.evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(
    [
      "/crafts",
      "/crafts/kantha",
      "/crafts/sabai",
      "/crafts/pattachitra",
      "/crafts/dokra",
      "/crafts/chhau-mask-making",
    ]
  )
  // Under the navigation's rows, which leave Crafts of India to it. A phone's header names no craft.
  const gifts = menu.getByRole("link", { name: "Gifts under ₹1,000" })
  expect((await rows.first().boundingBox())!.y).toBeGreaterThan((await gifts.boundingBox())!.y)
  await rows.last().scrollIntoViewIfNeeded()
  await expect.poll(() => new Set(asked).size).toBe(5)
  for (const row of (await rows.all()).slice(1)) {
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(56)
  }
  await expectNoOverflow(page)
  await expectAccessible(page)

  // A row closes the menu as it leads to its page, and on that page the menu marks it alone.
  await rows.first().click()
  await expectPageHeading(page.getByRole("main").filter({ visible: true }), "Crafts of India")
  await expect(menu).toBeHidden()
  await open.click()
  await expect(menu.locator('[aria-current="page"]')).toHaveText("Crafts of India")
})
