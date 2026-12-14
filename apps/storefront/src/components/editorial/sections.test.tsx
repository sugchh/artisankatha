import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readCatalog } from "@/lib/data/pieces"
import type { HomePlate } from "@/lib/home"
import type { Piece } from "@/lib/piece"

import { JustInRow, JustInSection } from "./just-in"
import { Plate } from "./plate"

// The home's two sections that this store draws before the crafts: the plate, with the newest
// arrival batch or in the store's own words, and "Just in at the stall". The old store's
// sections.test.tsx reads the crafts' facet, so it comes with slice 41 and takes this file's place
// (ADR 0046).

// A test has no Next.js router, so a plain link stands in for next/link, and a URL object becomes
// its path. getImageProps reads the build's image settings, which a test doesn't have, so a
// stand-in hands back what it was asked for, which keeps how the card asks for its photograph.
// The read of the pieces is stubbed, so each case hands the section its own.
vi.mock("next/link", () => ({
  default: ({
    href,
    className,
    children,
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string | { pathname?: string; search?: string }
  }) => (
    <a
      href={typeof href === "string" ? href : `${href.pathname}${href.search ?? ""}`}
      className={className}
    >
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
  badge: null,
  left: null,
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
  batches: [],
})

const STORE: HomePlate = { kind: "store" }

/** The plate of a Kantha batch whose three photographs are the second, fourth and ninth pieces'. */
const BATCH: HomePlate = {
  kind: "batch",
  batch: "arrived-kantha",
  heading: "Kantha, unpacked on 11\u00a0December",
  lead: "35 pieces.",
  photos: [2, 4, 9].map((n) => ({
    url: `http://localhost:9000/static/piece-${n}.webp`,
    alt: `Piece ${n} from the front`,
    handle: `piece-${n}`,
  })),
}

/** The section as the server draws it under this plate, or null when it draws nothing. */
async function justIn(plate: HomePlate = STORE): Promise<string | null> {
  const element = await JustInSection({ plate })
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
    const html = renderToStaticMarkup(<Plate plate={STORE} />)

    expect(html).toMatch(/^<section aria-labelledby="plate-heading"/)
    expect(html).toMatch(/<h1 id="plate-heading"[^>]*>Stitched, cast, woven and painted<\/h1>/)
    expect(html).toContain(">Kantha, dokra, sabai and pattachitra from West Bengal.</p>")
    expect(tags(html, "a")).toEqual([
      expect.stringMatching(/^<a href="\/shop" class="[^"]*\bbg-haldi\b/),
    ])
    expect(html).toContain(">Shop all pieces</a>")
    expect(html).not.toContain("<img")
    expect(html).not.toContain("hi-Latn")
  })

  it("heads it with the newest batch: the aside, the batch's words, See the new batch and its three photographs", () => {
    const html = renderToStaticMarkup(<Plate plate={BATCH} />)

    expect(html).toMatch(/<p lang="hi-Latn"[^>]*>Ek dum fresh!<\/p>/)
    expect(html).toMatch(/<h1 id="plate-heading"[^>]*>Kantha, unpacked on 11\u00a0December<\/h1>/)
    expect(html).toContain(">35 pieces.</p>")
    // The page's one haldi button, to the shop listing the batch.
    expect(tags(html, "a")).toEqual([
      expect.stringMatching(/^<a href="\/shop\?batch=arrived-kantha" class="[^"]*\bbg-haldi\b/),
    ])
    expect(html).toContain(">See the new batch</a>")
    const images = tags(html, "img")
    expect(images).toHaveLength(3)
    expect(images[0]).toContain('alt="Piece 2 from the front"')
    // The lead is the home's largest paint: fetched first. The pair loads at once, as it is seen.
    expect(images[0]).toMatch(/loading="eager" fetchPriority="high"/)
    for (const image of images.slice(1)) expect(image).toMatch(/loading="eager"(?!.*fetchPriority)/)
    // Each photograph whole in its well from 768 to 1,023 px, and cropped to its box elsewhere.
    for (const image of images) expect(image).toMatch(/object-cover md:max-lg:object-contain/)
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

  it("leaves the plate's pieces until last, so each photograph shows once, and lets every photograph wait", async () => {
    const html = (await justIn(BATCH))!
    const names = [...html.matchAll(/>(Piece \d)<\/a>/g)].map(([, name]) => name)

    expect(names).toEqual(["Piece 1", "Piece 3", "Piece 5", "Piece 6", "Piece 7", "Piece 8"])
    // The plate's photographs fill the first screen.
    for (const image of tags(html, "img"))
      expect(image).toMatch(/loading="lazy"(?!.*fetchPriority)/)
  })

  it("leaves out a card's arrival badge, since the section names its pieces as just in", async () => {
    read.mockResolvedValue(
      firstPage([
        { ...piece(1), badge: { kind: "arrived", label: "Arrived 11\u00a0Dec" }, left: 3 },
        { ...piece(2), badge: { kind: "made_to_order", label: "Made to order" } },
      ])
    )
    const html = (await justIn())!

    expect(html).not.toContain("Arrived")
    expect(html).toContain(">Made to order</span>")
    expect(html).toContain(">3 left</span>")
  })

  it("fetches the first row's photographs first while the plate above them has none", async () => {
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
