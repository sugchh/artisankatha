import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readCatalog } from "@/lib/data/pieces"
import type { Piece } from "@/lib/piece"

import { JustInRow, JustInSection } from "./just-in"
import { Plate } from "./plate"

// The home's two sections that this store can draw before round 3: the plate in the store's own
// words, and "Just in at the stall". The old store's sections.test.tsx is built on round 3's
// catalogue answer, so it comes then and takes this file's place (ADR 0046).

// A test has no Next.js router, so a plain link stands in for next/link, and a URL object becomes
// its path. getImageProps reads the build's image settings, which a test doesn't have, so a
// stand-in hands back what it was asked for, which keeps how the card asks for its photograph.
// The read of the pieces is stubbed, so each case hands the section its own.
vi.mock("next/link", () => ({
  default: ({
    href,
    className,
    children,
  }: Omit<ComponentProps<"a">, "href"> & { href: string | { pathname?: string } }) => (
    <a href={typeof href === "string" ? href : href.pathname} className={className}>
      {children}
    </a>
  ),
}))
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))
vi.mock("next/server", () => ({ connection: async () => {} }))
vi.mock("@/lib/data/pieces", () => ({ readCatalog: vi.fn() }))

const read = vi.mocked(readCatalog)

const piece = (n: number): Piece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  price: toPaise(1250),
  photo: `http://localhost:9000/static/piece-${n}.webp`,
})
const SIX = [1, 2, 3, 4, 5, 6].map(piece)

/** The catalogue's first page as readCatalog answers it, with these cards. */
const firstPage = (cards: Piece[]) => ({
  cards,
  total: cards.length,
  page: 1,
  page_size: 24,
  page_count: Math.ceil(cards.length / 24),

  facets: { type: [], price: [] },
})

/** The section as the server draws it, or null when it draws nothing. */
async function justIn(): Promise<string | null> {
  const element = await JustInSection()
  return element === null ? null : renderToStaticMarkup(element)
}

/** Every opening tag of one element in the markup. */
const tags = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`, "g")) ?? []

beforeEach(() => {
  read.mockReset()
  read.mockResolvedValue(firstPage([...SIX, piece(7), piece(8)]))
})

describe("the plate", () => {
  it("heads the home with the store's own words and one way into the shop, while no batch has arrived", () => {
    const html = renderToStaticMarkup(<Plate />)

    expect(html).toMatch(/^<section aria-labelledby="plate-heading"/)
    expect(html).toMatch(/<h1 id="plate-heading"[^>]*>Stitched, cast, woven and painted<\/h1>/)
    expect(html).toContain(">Kantha, dokra, sabai and pattachitra from West Bengal.</p>")
    expect(tags(html, "a")).toEqual([
      expect.stringMatching(/^<a href="\/shop" class="[^"]*\bbg-haldi\b/),
    ])
    expect(html).toContain(">Shop all pieces</a>")
  })
})

describe("Just in at the stall", () => {
  it("shows the six newest pieces, each named in an h3 under the section's h2", async () => {
    const html = (await justIn())!

    // The catalogue's first page, newest first, which the shop's first page shares.
    expect(read).toHaveBeenCalledWith()
    expect(html).toContain('<section aria-labelledby="just-in-heading"')
    expect(html).toMatch(/<h2 id="just-in-heading"[^>]*>Just in at the stall<\/h2>/)
    expect(tags(html, "h3")).toHaveLength(6)
    expect(html).toContain(">Piece 6</a>")
    expect(html).not.toContain(">Piece 7</a>")
    expect(tags(html, "h2")).toHaveLength(1)
  })

  it("is four across from 768 px, and shows the fifth and sixth only from 640 to 767 px, where its rows are three across", async () => {
    const html = (await justIn())!
    const items = tags(html, "li")

    expect(items).toHaveLength(6)
    for (const item of items.slice(0, 4)) expect(item).not.toContain("hidden")
    for (const item of items.slice(4)) expect(item).toMatch(/max-sm:hidden md:hidden/)
    expect(html).toMatch(/<ul role="list" class="[^"]*sm:grid-cols-3 [^"]*md:grid-cols-4/)
    expect(html).toContain(
      'sizes="(min-width: 90rem) 310px, (min-width: 48rem) 22vw, (min-width: 40rem) 30vw, 44vw"'
    )
  })

  it("fetches the first row's photographs first, since the plate above them has none", async () => {
    const images = tags((await justIn())!, "img")

    expect(images).toHaveLength(6)
    for (const image of images.slice(0, 2)) expect(image).toContain('fetchPriority="high"')
    for (const image of images.slice(2, 4))
      expect(image).toMatch(/loading="eager"(?!.*fetchPriority)/)
    // The fifth and sixth are hidden on a phone, and a hidden photograph that waits is never fetched.
    for (const image of images.slice(4)) expect(image).toContain('loading="lazy"')
  })

  it("leads to everything new twice: a link by the heading from 768 px, a pill under the pieces below it", async () => {
    const html = (await justIn())!
    const seeAll = [...html.matchAll(/<a href="([^"]*)" class="([^"]*)">See everything new</g)]

    expect(seeAll.map(([, href]) => href)).toEqual(["/shop", "/shop"])
    const [byHeading, underPieces] = seeAll.map(([, , classes]) => classes!.split(" "))
    expect(byHeading).toEqual(expect.arrayContaining(["hidden", "md:inline-flex"]))
    // A button's own inline-flex would show the link on a phone too, whatever comes after it.
    expect(byHeading).not.toContain("inline-flex")
    expect(underPieces).toEqual(expect.arrayContaining(["w-full", "md:hidden"]))
  })

  it("isn't on the page while the stall has no piece, so the home doesn't read as a closed shop", async () => {
    read.mockResolvedValue(firstPage([]))

    expect(await justIn()).toBeNull()
  })
})

describe("Just in as one row, under a page that already leads to the newest pieces", () => {
  const row = (pieces: Piece[]) => renderToStaticMarkup(<JustInRow pieces={pieces} />)

  it("draws the four newest named by its h2, every one at every width, with no link of its own", () => {
    const html = row(SIX.slice(0, 4))

    expect(html).toMatch(/^<section aria-labelledby="just-in-heading"/)
    expect(html).toMatch(/<h2 id="just-in-heading"[^>]*>Just in at the stall<\/h2>/)
    expect(tags(html, "h3")).toHaveLength(4)
    expect(html).not.toContain("See everything new")
    // Two across on a phone, three from 640 px, four from 768 px: no card hides (ADR 0073).
    expect(tags(html, "li").join(" ")).not.toContain("hidden")
    expect(html).toMatch(
      /<ul role="list" class="grid grid-cols-2 [^"]*sm:grid-cols-3 [^"]*md:grid-cols-4/
    )
    expect(html).toContain(
      'sizes="(min-width: 90rem) 310px, (min-width: 48rem) 22vw, (min-width: 40rem) 30vw, 44vw"'
    )
  })

  it("loads the first two cards' photographs at once at low priority, and lets the other two wait", () => {
    const html = row(SIX.slice(0, 4))
    const images = tags(html, "img")

    expect(images).toHaveLength(4)
    for (const image of images.slice(0, 2))
      expect(image).toMatch(/loading="eager" fetchPriority="low"/)
    for (const image of images.slice(2)) expect(image).toMatch(/loading="lazy"(?!.*fetchPriority)/)
    // Every page's answer carries the not-found page, so a preload here would be on every page.
    expect(html).not.toContain('rel="preload"')
  })

  it("draws nothing while the stall has no piece, or couldn't be read", () => {
    expect(row([])).toBe("")
  })
})
