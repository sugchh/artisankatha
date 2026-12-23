import { expect, test, type Locator, type Page } from "@playwright/test"

import { adminApi } from "../admin-api"
import {
  enlargeText,
  expectNoOverflow,
  expectTextInsideBoxes,
  waitForStreamedSections,
} from "../browse/checks"
import { RELEASE_WORDS, forgetAbout, saveAbout, sixPhotographs } from "../stack/about"
import { STOREFRONT } from "../stack/addresses"

// About as the owner drew it on 24 December 2026 (ADR 0175; DESIGN.md, About's opening), read in px
// off the page. It is a shopper's page, and its cases run in the `admin` project because each saves
// a version of it, which is live at once for the whole stack. browse/information.spec.ts reads the
// page with axe at 360 and 1,280 px.

const ABOUT = `${STOREFRONT}/about`

/** Whether two lengths of a drawing are one, to a px. */
const CLOSE = 1

type Box = { x: number; y: number; width: number; height: number }

/** The parts of the opening, and the photographs' frames in the page's order. */
async function openingOf(page: Page) {
  const main = page.getByRole("main")
  const box = async (part: Locator) => (await part.boundingBox())!
  const photographs: Box[] = []
  for (const photograph of await main.getByRole("img").all()) {
    photographs.push(await box(photograph))
  }
  const greeting = await box(main.getByText(RELEASE_WORDS.greeting, { exact: true }))
  const title = await box(main.getByRole("heading", { level: 1 }))
  const lead = await box(main.getByText(RELEASE_WORDS.lead))
  const button = await box(main.getByRole("link", { name: RELEASE_WORDS.first_button }).first())
  return {
    trail: await box(page.getByRole("navigation", { name: "Breadcrumb" })),
    words: [greeting, title, lead, button] as const,
    photographs,
    /** The section under the opening. */
    after: await box(main.getByRole("region", { name: RELEASE_WORDS.owner_heading })),
  }
}

const bottomOf = (box: Box) => box.y + box.height
const rightOf = (box: Box) => box.x + box.width

/** The space between each of these and the next, down the page. */
const spacesDown = (boxes: readonly Box[]) =>
  boxes.slice(1).map((box, at) => Math.round(box.y - bottomOf(boxes[at]!)))

// The canvas draws the opening at 360, 390, 768, 1,024, 1,440 and 1,920 px: these are its numbers.
// 639, 640 and 1,023 px are its two layouts at the widths where they change, in the same shares of
// the page's column. `photograph` is how wide a photograph's frame is, `gap` the space round it, and
// `lowered` how far the one column stands under the others.
const DRAWN = [
  { width: 360, columns: 2, photograph: 151.05, gap: 17.9, lowered: 40.28, margin: 20 },
  { width: 390, columns: 2, photograph: 165.21, gap: 19.58, lowered: 44.06, margin: 20 },
  { width: 639, columns: 2, photograph: 282.74, gap: 33.51, lowered: 75.4, margin: 20 },
  { width: 640, columns: 3, photograph: 183.67, gap: 24.49, lowered: 55.1, margin: 20 },
  { width: 768, columns: 3, photograph: 215.51, gap: 28.73, lowered: 64.65, margin: 32 },
  { width: 1023, columns: 3, photograph: 293.57, gap: 39.14, lowered: 88.07, margin: 32 },
  { width: 1024, columns: 3, photograph: 165.31, gap: 22.04, lowered: 49.59, margin: 40 },
  { width: 1440, columns: 3, photograph: 180, gap: 24, lowered: 54, margin: 64 },
  { width: 1920, columns: 3, photograph: 180, gap: 24, lowered: 54, margin: 304 },
] as const

test("About's opening stands as the owner drew it at every width", async ({ page, request }) => {
  await saveAbout(await adminApi(request))
  await page.goto(ABOUT)
  await waitForStreamedSections(page)
  await page.evaluate(() => document.fonts.ready)

  for (const { width, columns, photograph, gap, lowered, margin } of DRAWN) {
    await test.step(`${width} px`, async () => {
      await page.setViewportSize({ width, height: 900 })
      const { trail, words, photographs, after } = await openingOf(page)
      const near = (value: number, expected: number, what: string) =>
        expect(Math.abs(value - expected), `${what}: ${value}, drawn at ${expected}`).toBeLessThan(
          CLOSE
        )

      // Six frames at 4:5, down one column and then the next. One column stands lower: the right one
      // of two, the middle one of three.
      expect(photographs).toHaveLength(6)
      const [first] = photographs
      const height = photograph * 1.25
      for (const [at, frame] of photographs.entries()) {
        const rows = 6 / columns
        const column = Math.floor(at / rows)
        near(frame.width, photograph, `photograph ${at + 1}'s width`)
        near(frame.height, height, `photograph ${at + 1}'s height`)
        near(frame.x - first!.x, column * (photograph + gap), `photograph ${at + 1}'s left`)
        near(
          frame.y - first!.y,
          (at % rows) * (height + gap) + (column === 1 ? lowered : 0),
          `photograph ${at + 1}'s top`
        )
      }

      // The words are 12 px apart on a phone and 20 px from 768 px, the button 8 px more.
      const apart = width < 768 ? 12 : 20
      expect(spacesDown(words)).toEqual([apart, apart, apart + 8])
      for (const part of words) near(part.x, margin, "the words' left edge")
      expect(words[2].width).toBeLessThanOrEqual(560)

      const top = first!.y
      const foot = Math.max(...photographs.map(bottomOf))
      const left = first!.x
      const right = Math.max(...photographs.map(rightOf))
      if (width < 1024) {
        // The words, then the photographs across the page's column.
        near(words[0].y - bottomOf(trail), 16, "the trail to the words")
        near(top - bottomOf(words[3]), 32, "the words to the photographs")
        near(left, margin, "the photographs' left edge")
        near(right, width - margin, "the photographs' right edge")
      } else {
        // The words beside them, level with their middle.
        near(top - bottomOf(trail), 24, "the trail to the photographs")
        near(right, width - margin, "the photographs' right edge")
        near((words[0].y + bottomOf(words[3])) / 2, (top + foot) / 2, "the words' middle")
        expect(left - Math.max(...words.map(rightOf))).toBeGreaterThanOrEqual(24 - CLOSE)
      }
      near(after.y - foot, width < 1024 ? 48 : width < 1440 ? 64 : 96, "the next section's space")
      await expectNoOverflow(page)
    })
  }
})

test("with no photographs About's words stand alone, and nothing is held empty for them", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await forgetAbout(api)
  try {
    await page.goto(ABOUT)
    await waitForStreamedSections(page)
    await expect(page.getByRole("main").getByRole("img")).toHaveCount(0)
    for (const [width, space] of [
      [390, 48],
      [768, 48],
      [1024, 64],
      [1440, 96],
    ] as const) {
      await page.setViewportSize({ width, height: 900 })
      const { trail, words, after } = await openingOf(page)
      expect(spacesDown([trail, words[0]])).toEqual([width < 1024 ? 16 : 24])
      expect(spacesDown([words[3], after]), `under the button at ${width} px`).toEqual([space])
      await expectNoOverflow(page)
    }
  } finally {
    await saveAbout(api)
  }
})

/** The photograph an address of the resizer's draws, and how wide the file is. */
const fileOf = (address: string) => {
  const { searchParams } = new URL(address, STOREFRONT)
  return { photograph: searchParams.get("url")!, width: Number(searchParams.get("w")) }
}

test("About asks for the first screen's photographs first, and each in a file that fits its frame", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const photographs = await sixPhotographs(api)
  await saveAbout(api)
  const asked: string[] = []
  page.on("request", (request) => {
    if (request.url().includes("/_next/image")) asked.push(fileOf(request.url()).photograph)
  })

  for (const width of [390, 768, 1440]) {
    await test.step(`${width} px`, async () => {
      asked.length = 0
      await page.setViewportSize({ width, height: 844 })
      await page.goto(ABOUT)
      const shown = page.getByRole("main").getByRole("img")
      await expect(shown).toHaveCount(6)
      await shown.last().scrollIntoViewIfNeeded()
      for (const photograph of await shown.all()) {
        await expect
          .poll(() =>
            photograph.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)
          )
          .toBeTruthy()
        // The smallest of the files on offer that fills the frame at this screen's px.
        const { chosen, offered, frame } = await photograph.evaluate((img: HTMLImageElement) => ({
          chosen: img.currentSrc,
          offered: img.srcset.split(", ").map((file) => parseInt(file.split(" ")[1]!)),
          frame: img.getBoundingClientRect().width * devicePixelRatio,
        }))
        expect(fileOf(chosen).width).toBe(Math.min(...offered.filter((file) => file >= frame)))
      }

      // A phone's first screen shows the top two of each column, so the lowest two wait their turn
      // at every width: which are asked for first is one order for all of them.
      const [one, two, three, four, five, six] = photographs.map(({ url }) => url)
      expect(asked[0]).toBe(one)
      expect(asked.slice(0, 4).sort()).toEqual([one, two, four, five].sort())
      expect(asked.slice(4).sort()).toEqual([three, six].sort())
    })
  }
})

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

/**
 * No line of the page's words lies over another part's words or over a photograph, or past the
 * screen's sides. Words kept for a screen reader alone are clipped out of sight, and don't count.
 */
async function expectNothingCovered(page: Page) {
  const covered = await page.getByRole("main").evaluate((main) => {
    const parts: { name: string; owner: Element; box: DOMRect }[] = []
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const owner = node.parentElement!
      if (!node.textContent?.trim() || !owner.checkVisibility()) continue
      if (getComputedStyle(owner).clipPath === "inset(50%)") continue
      const range = document.createRange()
      range.selectNodeContents(node)
      // A line of a tight heading is drawn taller than the room it takes, so each is read by its
      // middle half.
      for (const { x, y, width, height } of range.getClientRects()) {
        const box = new DOMRect(x, y + height / 4, width, height / 2)
        parts.push({ name: `"${node.textContent.trim().slice(0, 20)}"`, owner, box })
      }
    }
    for (const img of main.querySelectorAll("img")) {
      parts.push({ name: img.alt, owner: img, box: img.getBoundingClientRect() })
    }
    const found: string[] = []
    for (const [at, a] of parts.entries()) {
      if (a.box.left < -0.5 || a.box.right > document.documentElement.clientWidth + 0.5) {
        found.push(`${a.name} runs off the screen`)
      }
      for (const b of parts.slice(at + 1)) {
        if (
          a.owner !== b.owner &&
          Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 0.5 &&
          Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 0.5
        ) {
          found.push(`${a.name} and ${b.name} lie over each other`)
        }
      }
    }
    return found
  })
  expect(covered).toEqual([])
}

/**
 * No text and no button breaks a word in two, so each has room for its longest. A heading may, as
 * every heading of the store does when the text is enlarged (theme.css).
 */
async function expectWordsWhole(page: Page) {
  const broken = await page.getByRole("main").evaluate((main) => {
    const found: string[] = []
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const owner = node.parentElement!
      if (!owner.checkVisibility() || owner.closest("h1, h2, h3")) continue
      for (const word of node.textContent!.matchAll(/[^\s-]+/g)) {
        const range = document.createRange()
        range.setStart(node, word.index)
        range.setEnd(node, word.index + word[0].length)
        const tops = [...range.getClientRects()].map(({ top }) => Math.round(top))
        if (new Set(tops).size > 1)
          found.push(`"${word[0]}" in "${node.textContent!.slice(0, 20)}"`)
      }
    }
    return found
  })
  expect(broken).toEqual([])
}

const FILLINGS = [
  { what: "the release's words", words: RELEASE_WORDS },
  { what: "every text at its limit", words: filledWith("Crafts of West Bengal ") },
  { what: "every text one unbroken word at its limit", words: filledWith("Shantiniketan") },
]

for (const { what, words } of FILLINGS) {
  test(`About holds ${what} on every screen, with the text at 200 percent too`, async ({
    page,
    request,
  }) => {
    const api = await adminApi(request)
    await saveAbout(api, words)
    try {
      for (const width of [360, 390, 639, 640, 768, 1023, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 })
        await page.goto(ABOUT)
        await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(
          words.title
        )
        for (const percent of [100, 200]) {
          await test.step(`${width} px at ${percent} percent`, async () => {
            await enlargeText(page, percent)
            await expectNoOverflow(page)
            await expectTextInsideBoxes(page)
            await expectNothingCovered(page)
            // A word of 24 letters or 40 has no line that holds it on a phone.
            if (!what.includes("unbroken")) await expectWordsWhole(page)
          })
        }
      }
    } finally {
      await saveAbout(api)
    }
  })
}
