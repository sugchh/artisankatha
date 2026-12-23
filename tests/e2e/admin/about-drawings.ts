import { expect, type Locator, type Page } from "@playwright/test"

import { waitForStreamedSections } from "../browse/checks"
import { RELEASE_WORDS } from "../stack/about"
import { STOREFRONT } from "../stack/addresses"

// About is drawn twice (ADR 0175): the storefront's page, and Admin's drawing of it in the About
// editor. This reads what each one draws and says where they differ: every word, photograph, icon
// and filled box, in the page's order, with its look and where it stands. A change to the design
// changes both drawings, or the comparison names what it left behind.

/** The widths the editor draws the page at, by the names of its tabs, with a screen for each. */
export const SCREENS = {
  Laptop: { width: 1440, height: 900 },
  Phone: { width: 390, height: 844 },
} as const
export type Screen = keyof typeof SCREENS

/** One thing a drawing draws. */
type Part = Readonly<{
  /** A word, a photograph by its address and its alt text, an icon by its lines, or a filled box. */
  what: string
  /** Its colours, its type, or how a photograph is cropped to its frame. */
  look: string
  /** Its box in px, one for each line of a broken word: left, top, width, height. */
  boxes: readonly (readonly number[])[]
}>

/**
 * How far a box may stand from its twin, in px: less than an eye or a browser's rounding can show.
 * The furthest seen is 0.03, where the store works a photograph's width out as a share of its row.
 */
const SAME = 0.1

/**
 * Reads what is drawn inside `root`, which holds a page `width` px wide and nothing else but its
 * trail. Boxes are measured from that page's left edge, and from the top of its first word, as the
 * store has its trail over the page and Admin doesn't.
 */
async function partsOf(root: Locator, width: number): Promise<Part[]> {
  return root.evaluate(async (root, width) => {
    await document.fonts.ready
    const inside = [root, ...root.querySelectorAll("*")] as HTMLElement[]
    const page = inside.find(({ offsetWidth }) => offsetWidth === width)
    if (!page) throw new Error(`Nothing here is ${width} px wide.`)

    const NO_FILL = "rgba(0, 0, 0, 0)"
    type Read = { what: string; look: string; rects: DOMRect[] }
    const parts: Read[] = []
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node instanceof Element && node.matches("nav, style, script, [hidden]")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof Text) {
        const { color, fontSize, fontWeight, lineHeight, letterSpacing } = getComputedStyle(
          node.parentElement!
        )
        for (const word of node.data.matchAll(/\S+/g)) {
          const range = document.createRange()
          range.setStart(node, word.index)
          range.setEnd(node, word.index + word[0].length)
          const type = [fontSize, lineHeight, letterSpacing].map((size) =>
            Number.isNaN(parseFloat(size)) ? size : parseFloat(size).toFixed(1)
          )
          parts.push({
            what: `"${word[0]}"`,
            look: [color, fontWeight, ...type].join(" "),
            rects: [...range.getClientRects()],
          })
        }
      } else if (node instanceof HTMLImageElement) {
        const { objectFit, objectPosition } = getComputedStyle(node)
        // The storefront's photograph comes through its resizer, whose address holds its own.
        const address = new URL(node.getAttribute("src")!, location.href)
        parts.push({
          what: `photograph ${address.searchParams.get("url") ?? address.href}, "${node.alt}"`,
          look: `${objectFit} ${objectPosition}`,
          rects: [node.getBoundingClientRect()],
        })
      } else if (node instanceof SVGSVGElement) {
        const { color, strokeWidth } = getComputedStyle(node)
        const lines = [...node.children].map((line) =>
          [line.tagName, ...["d", "points", "cx", "cy", "r"].map((name) => line.getAttribute(name))]
            .filter(Boolean)
            .join(" ")
        )
        parts.push({
          what: `icon ${lines.join(", ")}`,
          look: `${color} ${strokeWidth}`,
          rects: [node.getBoundingClientRect()],
        })
      } else if (node instanceof HTMLElement) {
        const { backgroundColor, borderRadius } = getComputedStyle(node)
        if (backgroundColor === NO_FILL || node.offsetWidth === width) continue
        parts.push({
          what: "filled box",
          look: `${backgroundColor} ${borderRadius}`,
          rects: [node.getBoundingClientRect()],
        })
      }
    }

    // What the title stands on, which the document paints on the store and the drawing in Admin.
    let ground: Element = page.querySelector("h1")!
    while (getComputedStyle(ground).backgroundColor === NO_FILL) ground = ground.parentElement!
    parts.push({ what: "ground", look: getComputedStyle(ground).backgroundColor, rects: [] })

    const left = page.getBoundingClientRect().left
    const top = parts.find(({ what }) => what.startsWith('"'))!.rects[0]!.top
    return parts.map(({ what, look, rects }) => ({
      what,
      look,
      boxes: rects.map((box) => [box.x - left, box.y - top, box.width, box.height]),
    }))
  }, width)
}

/** The storefront's page, on a screen of its own. */
export async function storesDrawing(shopper: Page, screen: Screen) {
  await shopper.setViewportSize(SCREENS[screen])
  await shopper.goto(`${STOREFRONT}/about`)
  await waitForStreamedSections(shopper)
  const main = shopper.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible()
  return partsOf(main, SCREENS[screen].width)
}

/** The editor's drawing of the page, which stands alone under the tab of its width. */
export const drawingFor = (admin: Page, screen: Screen) =>
  admin.getByRole("tabpanel", { name: screen })

/** What the editor draws at one width, on a screen wide enough to draw it at its whole size. */
export async function adminsDrawing(admin: Page, screen: Screen) {
  await admin.setViewportSize({ width: 1800, height: 900 })
  await admin.getByRole("tab", { name: screen }).click()
  return partsOf(drawingFor(admin, screen), SCREENS[screen].width)
}

/** Where the two drawings differ, a line for each part that isn't the same in both. */
export function differences(store: readonly Part[], admin: readonly Part[]): string[] {
  const names = (parts: readonly Part[]) => parts.map(({ what }) => what)
  const at = names(store).findIndex((what, at) => admin[at]?.what !== what)
  if (at !== -1 || store.length !== admin.length) {
    const first = at === -1 ? store.length : at
    const nothing = "nothing more"
    return [
      `part ${first + 1} is ${names(store)[first] ?? nothing} on the store, and ${names(admin)[first] ?? nothing} in Admin`,
    ]
  }
  const written = (boxes: Part["boxes"]) =>
    boxes.map((box) => box.map((length) => length.toFixed(2)).join(" ")).join(" and ")
  return store.flatMap(({ what, look, boxes }, at) => {
    const twin = admin[at]!
    const moved =
      boxes.length !== twin.boxes.length ||
      boxes.some((box, line) =>
        box.some((length, side) => Math.abs(length - twin.boxes[line]![side]!) > SAME)
      )
    return [
      ...(look === twin.look ? [] : [`${what} is ${look} on the store, and ${twin.look} in Admin`]),
      ...(moved
        ? [`${what} is at ${written(boxes)} on the store, and at ${written(twin.boxes)} in Admin`]
        : []),
    ]
  })
}

/** How many letters each place takes (ADR 0175's prototype; issue 379). */
const LIMITS = {
  greeting: 24,
  title: 40,
  lead: 200,
  first_button: 24,
  owner_heading: 40,
  owner_text: 800,
  works_heading: 40,
  first_statement_title: 40,
  first_statement_text: 260,
  second_statement_title: 40,
  second_statement_text: 260,
  third_statement_title: 40,
  third_statement_text: 260,
  close_heading: 40,
  close_line: 120,
  last_button: 24,
}

/** Every place filled to its last letter with these words, over and over. */
const filledWith = (words: string) =>
  Object.fromEntries(
    Object.entries(LIMITS).map(([place, limit]) => [
      place,
      // A space at the end would go as the save trims it.
      words.repeat(limit).slice(0, limit).replace(/ $/, "m"),
    ])
  ) as typeof RELEASE_WORDS

/** What About's words may be: the release's, and the longest that its places take. */
export const FILLINGS = [
  { what: "the release's words", words: RELEASE_WORDS },
  { what: "every text at its limit", words: filledWith("Crafts of West Bengal ") },
  { what: "every text one unbroken word at its limit", words: filledWith("Shantiniketan") },
]
