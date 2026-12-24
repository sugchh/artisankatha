import AxeBuilder from "@axe-core/playwright"
import { expect, type Locator, type Page } from "@playwright/test"

// The checks every browse journey runs (04 E.7): axe with the WCAG 2.2 AA
// tags on the page as rendered, no horizontal overflow of the viewport, and
// the page's one heading after a client navigation; and for the journeys
// with a bar, the room the page keeps for it.

export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

export async function expectAccessible(page: Page) {
  await waitForStillPage(page)
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(results.violations).toEqual([])
}

/** Waits until axe can read the page: all of it streamed in, with its title and its fades over. */
export async function waitForStillPage(page: Page) {
  await waitForStreamedSections(page)
  // After a client-side navigation the page's metadata streams in beside its
  // content and can land a frame after it; axe scanning in between finds no
  // <title>. A page that has none still fails here, once the wait is over.
  await expect(page).not.toHaveTitle("")
  // axe reads the colours as drawn, so a fade or a colour change still running reads as neither
  // colour: a dialog fading in, or a button turning back from khadi to haldi once its add answers.
  // It waits for each one that is running and ends: a spinner turns for ever, so it is left out.
  await page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter(
        (run) => run.playState === "running" && run.effect?.getComputedTiming().endTime !== Infinity
      )
    await Promise.allSettled(ending.map((run) => run.finished))
  })
}

export async function expectNoOverflow(page: Page) {
  await waitForStreamedSections(page)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow).toBe(0)
}

/**
 * A piece card's craft and district, "Kantha, Birbhum", over the seed's
 * crafts: a mixed listing's cards carry it, and a section that says it
 * leaves it out (ADR-244).
 */
export const CRAFT_LINE = /^(Kantha|Dokra|Sabai|Pattachitra|Chhau mask making), \p{L}/u

// A grid of piece cards (05 §4.1, ADR-243, ADR-263): two across below 640 px,
// three from 640 px and five from 1024 px, four beside the facet panel (ADR
// 0176), and a post's pieces two or three from 640 px by their count (ADR-282). Counts the
// shown cards on each row, a row the cards whose top is its first one's.
export async function cardsOnEachRow(cards: Locator) {
  const shown = cards.filter({ visible: true })
  await expect(shown.first()).toBeVisible()
  const tops = await shown.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().top)
  )
  const rows: { top: number; count: number }[] = []
  for (const top of tops) {
    const row = rows.find((row) => Math.abs(top - row.top) < 1)
    if (row) row.count += 1
    else rows.push({ top, count: 1 })
  }
  return rows.map((row) => row.count)
}

/** The grid's first row holds `perRow` of the shown cards. */
export async function expectCardsPerRow(cards: Locator, perRow: number) {
  expect((await cardsOnEachRow(cards))[0]).toBe(perRow)
}

/**
 * Post rows with the photograph first (ADR-306): "From the blog" and a
 * post's More posts. Each row's cover comes first, `width` px wide, at 4:3
 * from 768 px and a square below, and its title beside it on the right,
 * level with its top.
 */
export async function expectPhotoFirstRows(rows: Locator, width: number) {
  const square = rows.page().viewportSize()!.width < 768
  for (const row of await rows.filter({ visible: true }).all()) {
    const cover = (await row.getByRole("img").boundingBox())!
    const title = (await row.getByRole("heading").boundingBox())!
    expect(Math.round(cover.width)).toBe(width)
    expect(cover.width / cover.height).toBeCloseTo(square ? 1 : 4 / 3, 1)
    expect(title.x).toBeGreaterThanOrEqual(cover.x + cover.width)
    expect(Math.abs(title.y - cover.y)).toBeLessThan(8)
  }
}

/**
 * The rows of "From the blog" (ADR-304): each shows one line of its date,
 * reading time and topic, and no summary, which the Blog's index and a
 * post's More posts alone show (ADR-307).
 */
export async function expectNoSummary(rows: Locator) {
  for (const row of await rows.filter({ visible: true }).all()) {
    await expect(row.locator("p").filter({ visible: true })).toHaveCount(1)
  }
}

// The page's social card (04 E.9): one og:image, on the page's own origin,
// answering as an image. Fetched in the browser, as Node on macOS does not
// resolve the stack's *.localhost host.
async function socialCard(page: Page) {
  const card = page.locator('meta[property="og:image"]')
  await expect(card).toHaveCount(1)
  const url = new URL((await card.getAttribute("content"))!)
  expect(url.origin).toBe(new URL(page.url()).origin)
  const type = await page.evaluate(async (target) => {
    const response = await fetch(target)
    return response.ok ? response.headers.get("content-type") : `HTTP ${response.status}`
  }, url.href)
  expect(type).toMatch(/^image\//)
  return { url, type }
}

// A page with a photograph of its own (ADR-218): its card is that
// photograph, at 1200 px through the image path the CI image serves
// photographs from (Next's optimiser; the deployed store's is the edge's),
// with its alt text. The old store's own image sizes made it 1280 px; this
// store keeps Next.js's, where the card is 1200 px (ADR 0104). A piece's card
// in a listing says nothing of its photograph, since the name beside it does,
// so a craft's page hands over the words its social card needs instead.
export async function expectPhotographCard(page: Page, photo: Locator, words?: RegExp) {
  const { url } = await socialCard(page)
  expect(url.pathname).toBe("/_next/image")
  expect(url.searchParams.get("w")).toBe("1200")
  const shown = new URL((await photo.getAttribute("src"))!, page.url())
  expect(url.searchParams.get("url")).toBe(shown.searchParams.get("url"))
  await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute(
    "content",
    words ?? (await photo.getAttribute("alt"))!
  )
}

// Every other page (ADR-250): the brand card, Next's app/opengraph-image.jpg,
// at its 1200 × 630 with the line it shows for its alt text.
export async function expectBrandCard(page: Page) {
  const { url, type } = await socialCard(page)
  expect(url.pathname).toBe("/opengraph-image.jpg")
  expect(type).toBe("image/jpeg")
  for (const [property, content] of [
    ["og:image:width", "1200"],
    ["og:image:height", "630"],
    ["og:image:alt", "artisankatha: Crafts of India, made by hand"],
  ] as const) {
    await expect(page.locator(`meta[property="${property}"]`)).toHaveAttribute("content", content)
  }
}

// After a client navigation Next keeps the page left mounted but hidden
// (Cache Components, ADR-115). A loaded machine can read the DOM in the
// moment both pages' headings are there, and a locator that finds two
// throws at once (release run 37320873368). A list of one text waits for
// the one heading and its text together, so neither is read from the page
// that is leaving, and a page that really shows two still fails.
export async function expectPageHeading(scope: Page | Locator, text: string | RegExp) {
  await expect(scope.getByRole("heading", { level: 1 })).toHaveText([text])
}

/**
 * After a client-side navigation the new page's h1 holds the focus, taken
 * with tabindex="-1" (05 §5.5, ADR-335), so the next Tab reaches the page
 * and not the footer. Returns the heading.
 */
export async function expectHeadingFocused(page: Page) {
  const heading = page.getByRole("main").getByRole("heading", { level: 1 })
  await expect(heading).toHaveCount(1)
  await expect(heading).toBeFocused()
  await expect(heading).toHaveAttribute("tabindex", "-1")
  return heading
}

/**
 * A form's main button (05 §7.6): across its form below 768 px, here at
 * 360, and its own width, narrower than the form, from 768 px, here at
 * 1280. Puts the viewport back as it found it.
 */
export async function expectFormButton(page: Page, button: Locator) {
  const viewport = page.viewportSize()!
  const widths = () =>
    button.evaluate((element) => ({
      button: element.getBoundingClientRect().width,
      form: element.closest("form")!.getBoundingClientRect().width,
    }))
  await page.setViewportSize({ width: 360, height: viewport.height })
  const narrow = await widths()
  expect(Math.abs(narrow.form - narrow.button)).toBeLessThan(1)
  await page.setViewportSize({ width: 1280, height: viewport.height })
  const wide = await widths()
  expect(wide.button).toBeLessThan(wide.form)
  await page.setViewportSize(viewport)
}

/**
 * The header's top row (05 §7.22, ADR-253): the bar across the screen the
 * header draws first, pinned to the top of the screen while the page
 * scrolls. The header itself takes no box (`display: contents`), and the
 * row sticks inside a taller one (shell-islands.tsx, ADR 0158).
 */
const HEADER_ROW = "body > header > div > div"
export const headerRow = (page: Page) => page.locator(HEADER_ROW)

/** The phone's pinned row at the default size: 56px and its 1px rule. */
export const PHONE_ROW = 57

/** The room the root keeps free at the top of the screen, as the browser computes it. */
export const scrollPaddingTop = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop)

/**
 * An overlay leaves the pinned row where it was (ADR-253): with the page
 * scrolled so the control that opens it stands 16px under the row (a
 * control in the row stays put), the row is at the top of the screen, and
 * once the overlay is open it is still drawn there, under the scrim, the
 * scroll lock moving nothing. The overlay is left open.
 */
export async function openOverPinnedRow(page: Page, control: Locator, overlay: Locator) {
  const row = headerRow(page)
  await control.evaluate((element, selector) => {
    const bar = document.querySelector(selector)!
    if (bar.contains(element)) return
    const under = bar.getBoundingClientRect().height + 16
    // To a place, not by a distance: a page scrolled down by a distance hides the row (ADR 0158).
    window.scrollTo(0, window.scrollY + element.getBoundingClientRect().top - under)
  }, HEADER_ROW)
  const before = (await row.boundingBox())!
  expect(before.y).toBe(0)
  await control.click()
  await expect(overlay).toBeVisible()
  await expect(row).toBeVisible()
  expect(await row.boundingBox()).toEqual(before)
}

// What the page keeps free for the bars over the screen's edges (05 §6.1):
// the body's bottom padding, which a toast's room alone sets, and the scroll
// padding at the top and the foot, as the browser computes them, each 16px
// more than its bars. The top is read over the header's row as drawn while
// it is pinned; a row with no room has its top far above the screen, and
// scrolls away with the page (ADR-253).
function roomForBars(page: Page) {
  return page.evaluate((selector) => {
    const scroll = getComputedStyle(document.documentElement)
    const row = document.querySelector(selector)!
    const pinned = parseFloat(getComputedStyle(row).top) >= 0
    const top = parseFloat(scroll.scrollPaddingTop)
    return {
      padding: getComputedStyle(document.body).paddingBottom,
      top: `${top - (pinned ? Math.round(row.getBoundingClientRect().height) : 0)}px`,
      bottom: scroll.scrollPaddingBottom,
    }
  }, HEADER_ROW)
}

// The room the page scrolls on past the body's end, which the phone's buy
// bar takes for itself (ADR-195). The page's height is a whole number of
// pixels and the body's end need not be, so it reads to within a pixel.
async function expectRoomPastBodyEnd(page: Page, height: number) {
  const end = await page.evaluate(
    () =>
      document.documentElement.scrollHeight -
      (document.body.getBoundingClientRect().bottom + window.scrollY)
  )
  expect(Math.abs(end - height)).toBeLessThanOrEqual(1)
}

/**
 * A phone's buy bar takes its own height after the page's end, and the
 * scroll padding keeps the same height free over the screen's foot: 76px
 * for a piece's button alone, 108px with a line over it or a total row (05
 * §7.31; ADR-166, ADR-192, ADR-195, ADR-243), and the pinned row's at the
 * top. Playwright's phones have no safe-area inset.
 */
export async function expectBarReserved(page: Page, bar: Locator, height: number) {
  expect((await bar.boundingBox())?.height).toBeCloseTo(height, 0)
  expect((await headerRow(page).boundingBox())?.height).toBeCloseTo(PHONE_ROW, 0)
  expect(await roomForBars(page)).toEqual({
    padding: "0px",
    top: "16px",
    bottom: `${height + 16}px`,
  })
  await expectRoomPastBodyEnd(page, height)
}

// The page keeps no room for a bar it does not show, though a page Next
// keeps hidden after a client navigation keeps its bars in the document
// (ADR-194). Polled, as the navigation's commit swaps the page shown.
export async function expectNoBarRoom(page: Page) {
  await expect
    .poll(() => roomForBars(page))
    .toEqual({ padding: "0px", top: "16px", bottom: "16px" })
  await expectRoomPastBodyEnd(page, 0)
}

// Enlarged text (WCAG 2.2 1.4.4; ADR-182, ADR-190): a stylesheet raises the
// root font size, as a user stylesheet or a text-only zoom does.
export async function enlargeText(page: Page, percent: number) {
  await waitForStreamedSections(page)
  await page.addStyleTag({ content: `html { font-size: ${percent}%; }` })
  await page.evaluate(() => document.fonts.ready)
}

// Each box drawn with a fill or an edge (a card, a pill, a button) in the
// page's main content holds every line of its text, left to right (ADR-190,
// ADR-191). Text that runs out of such a box lies over its neighbours while
// the page still fits the screen, so the enlarged-text tests read this
// beside the overflow. Text kept for a screen reader only is clipped out of
// sight and skipped, found by the clip-path `sr-only` sets rather than by
// its class, so text hidden only at some widths (the cookie table's column
// names in a panel under 28 rem, ADR-240) is still read where it shows. A
// box's padding is not read, and a field's value is
// `expectFieldValuesWhole`'s. A sheet or a dialog sits outside the main
// content, and is read when it is passed as the scope.
export async function expectTextInsideBoxes(page: Page, scope: Locator = page.getByRole("main")) {
  const escapes = await scope.evaluate((main) => {
    const visuallyHidden = (element: Element | null) => {
      for (let node = element; node; node = node.parentElement) {
        const style = getComputedStyle(node)
        if (style.position === "absolute" && style.clipPath === "inset(50%)") return true
      }
      return false
    }
    const found: string[] = []
    for (const box of main.querySelectorAll<HTMLElement>("*")) {
      const style = getComputedStyle(box)
      const drawn =
        style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
        parseFloat(style.borderLeftWidth) > 0 ||
        parseFloat(style.borderRightWidth) > 0
      const rect = box.getBoundingClientRect()
      if (!drawn || style.overflowX !== "visible" || style.display === "inline" || !rect.width) {
        continue
      }
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || visuallyHidden(node.parentElement)) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const line of range.getClientRects()) {
          if (line.right > rect.right + 0.5 || line.left < rect.left - 0.5) {
            found.push(`"${node.textContent.trim().slice(0, 30)}" outside ${box.className}`)
          }
        }
      }
    }
    return found
  })
  expect(escapes).toEqual([])
}

// Each field shown in the page's main content shows its whole value (WCAG
// 2.2 1.4.4; ADR-199): the words typed or chosen, measured in the field's own
// font, fit the field's width less its edges and its padding. A field draws
// its value itself, so a value cut short inside its field is no text the box
// check reads, and it moves nothing on the page. A select is read by its
// chosen option's words, the empty option's included. The journeys type
// values a field shows whole at the default size, as a PIN code and a city.
export async function expectFieldValuesWhole(page: Page) {
  const cut = await page.getByRole("main").evaluate((main) => {
    const context = document.createElement("canvas").getContext("2d")!
    const found: string[] = []
    for (const field of main.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "input, select"
    )) {
      const value =
        field instanceof HTMLSelectElement ? (field.selectedOptions[0]?.text ?? "") : field.value
      const box = field.getBoundingClientRect()
      if (!value || !box.width || ["hidden", "radio", "checkbox"].includes(field.type)) continue
      const style = getComputedStyle(field)
      context.font = style.font
      context.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing
      const needs = context.measureText(value).width
      const room =
        box.width -
        parseFloat(style.borderLeftWidth) -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight) -
        parseFloat(style.borderRightWidth)
      if (needs > room + 0.5) {
        found.push(`${field.name} "${value}" needs ${needs.toFixed(1)} px, has ${room.toFixed(1)}`)
      }
    }
    return found
  })
  expect(cut).toEqual([])
}

// React reveals a page's streamed sections in a batch after the load event,
// each one until then held in a hidden element behind a template marker, so
// a measure waits for the last marker to go and reads the whole page. Until
// then the page is its loader (ADR 0159), where a check that something is
// absent, or fits, would pass and say nothing.
export async function waitForStreamedSections(page: Page) {
  await page.waitForFunction(
    () => !document.querySelector("template[id^='B:'], [hidden][id^='S:']")
  )
}

/**
 * A keyboard walk through the page (WCAG 2.2 2.4.11): from the top, Tab
 * focuses every control in turn, and no control lies entirely behind what
 * covers the screen's edges.
 * - At the foot, the cover, the phone's buy bar or the bag's toast over it:
 *   no control outside it has its top at or under the cover's top. The bar
 *   grows past the scroll padding's estimate with enlarged text, so a
 *   control may be partly covered (ADR-195). The bar's own controls are the
 *   bar's walk's, so a walk under the toast skips them too (ADR-219).
 * - At the top, the header's pinned row, with the hold bar over it at
 *   checkout (ADR-253): no control outside the row has its foot at or above
 *   the row's foot while something else is drawn at its centre. The skip
 *   link, drawn over the row, is not behind it; a row that scrolled away
 *   with the page, as at enlarged text, holds nothing behind it.
 * A walk forward brings each control in at the screen's foot, so the walk
 * goes back up the page with Shift+Tab too, bringing each in at the top.
 */
export async function expectFocusNeverBehindBar(page: Page, cover?: Locator) {
  const behind = new Set<string>()
  let forward = 0
  for (const key of ["Tab", "Shift+Tab"]) {
    await page.evaluate((forward) => {
      const walked = [...document.querySelectorAll<HTMLElement>("[data-walked]")]
      const last = walked.sort((a, b) => Number(b.dataset.walked) - Number(a.dataset.walked))[0]
      for (const control of walked) control.removeAttribute("data-walked")
      if (forward) {
        // Forward from the top of the page, wherever the focus was: a blur
        // leaves Chromium's starting point for Tab where the focus stood, so
        // the walk starts from a mark at the body's start that takes no tab.
        window.scrollTo(0, 0)
        const start = document.createElement("span")
        start.tabIndex = -1
        document.body.prepend(start)
        start.focus({ preventScroll: true })
        start.remove()
      } else {
        // Back from the last control the walk forward reached.
        last?.setAttribute("data-walked", "")
        last?.focus()
      }
    }, key === "Tab")
    let walked = 0
    for (; walked < 400; walked++) {
      await page.keyboard.press(key)
      // The body stands for no cover at the foot.
      const focus = await (cover ?? page.locator("body")).evaluate(
        (shown, { step, selector }) => {
          const control = document.activeElement
          // The walk ends when focus leaves the page or comes round to a control it has seen.
          if (!(control instanceof HTMLElement) || control === document.body) return null
          if (control.hasAttribute("data-walked")) return null
          control.setAttribute("data-walked", String(step))
          const label = control.getAttribute("aria-label") ?? control.innerText
          const box = control.getBoundingClientRect()
          const underFoot =
            shown !== document.body &&
            !shown.contains(control) &&
            !control.closest("[data-buy-bar]") &&
            box.top >= shown.getBoundingClientRect().top - 0.5
          const row = document.querySelector(selector)!
          const drawn = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2
          )
          const underRow =
            !row.contains(control) &&
            box.bottom <= row.getBoundingClientRect().bottom + 0.5 &&
            !(drawn && control.contains(drawn))
          return {
            name: `${control.tagName.toLowerCase()} "${label.trim().slice(0, 40)}"`,
            behind: underFoot || underRow,
          }
        },
        { step: walked, selector: HEADER_ROW }
      )
      if (!focus) break
      if (focus.behind) behind.add(focus.name)
    }
    // Each walk ran: forward through the page, and back over at least half
    // of it, from the last control the walk forward reached.
    if (key === "Tab") forward = walked
    expect(walked, key).toBeGreaterThan(key === "Tab" ? 10 : forward / 2)
  }
  expect([...behind]).toEqual([])
}

/**
 * Scrolled to its end, the page ends over the phone's buy bar, which meets
 * the screen's foot (ADR-195): the footer's end, or the main content's at
 * checkout, which has no footer (05 §8.9). Both within half a pixel: at a
 * device pixel ratio such as the Pixel's 2.625, Linux's Chromium can stop
 * the scroll half a CSS pixel short of the end (ADR-203).
 */
export async function expectPageEndClearOfBar(page: Page, bar: Locator) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const end = (await page
    .locator("body > main, body > footer")
    .filter({ visible: true })
    .last()
    .boundingBox())!
  const box = (await bar.boundingBox())!
  expect(end.y + end.height).toBeLessThanOrEqual(box.y + 0.5)
  expect(Math.abs(box.y + box.height - page.viewportSize()!.height)).toBeLessThanOrEqual(0.5)
}

/** The not-found page's h1 (05 §8.16), which a missing path and the soft 404 of an unknown category, craft or piece show (ADR-100). */
export const NOT_FOUND_HEADING = "This page has wandered off"

// Sort (05 §7.26, ADR-163): a pill named for the current order, "Sort:
// Newest", that opens the sort menu from 1440px and the sort sheet below it;
// choosing an order submits the listing's form.
export function sortButton(scope: Page | Locator): Locator {
  return scope.getByRole("button", { name: /^Sort: / })
}

export function sortChoice(page: Page, order: string): Locator {
  return (page.viewportSize()?.width ?? 0) >= 1440
    ? page.getByRole("menu", { name: "Sort by" }).getByRole("menuitemradio", { name: order })
    : page.getByRole("dialog", { name: "Sort" }).getByRole("button", { name: order })
}

export async function chooseSort(page: Page, order: string) {
  await sortButton(page.getByRole("main")).click()
  await sortChoice(page, order).click()
}

// The Filters pill (05 §7.26, ADR-150): below 1440px it opens the filter
// sheet, named "Filters, 1 applied" while a filter applies.
export function filtersButton(scope: Page | Locator): Locator {
  return scope.getByRole("button", { name: /^Filters/ })
}

export function filterSheet(page: Page): Locator {
  return page.getByRole("dialog", { name: "Filters" })
}

/**
 * Waits until React owns an element. Until the page has hydrated, a press on a form's button posts
 * the form as a plain one, with no waiting state. React keeps an element's props under a key of
 * its own once it has hydrated the element.
 */
export async function waitForHydration(element: Locator) {
  const owned = () =>
    element.evaluate((node) => Object.keys(node).some((key) => key.startsWith("__reactProps$")))
  await expect.poll(owned).toBe(true)
}
