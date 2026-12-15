import { craftByHandle, toPaise, type CraftHandle } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { photo } from "@/lib/catalogue.fixtures"
import type { CraftRow } from "@/lib/crafts"
import type { HomePlate } from "@/lib/home"
import type { Piece } from "@/lib/piece"

import { CraftTilesSection } from "./craft-tiles"
import { JustInRow, JustInSection } from "./just-in"
import { Plate } from "./plate"

// The home's sections as the server draws them: the plate, with the newest arrival batch or in the
// store's own words, "Just in at the stall", and the craft tiles. What each shows is worked out
// before they draw (lib/home.test.ts), so each case hands a section its own. The old store's
// sections.test.tsx, as far as this store's sections go: its crafts page and craft's page are
// tested beside their pages, its type rail is Shop by type (type-rail.test.tsx), and "How the stall
// works" waits for slice 46.

// A test has no Next.js router, so a plain link stands in for next/link, and a URL object becomes
// its path. getImageProps reads the build's image settings, which a test doesn't have, so a
// stand-in hands back what it was asked for, which keeps how the card asks for its photograph.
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

const piece = (n: number): Piece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  craftLine: "Kantha, Birbhum",
  price: toPaise(1250),
  photo: `http://localhost:9000/static/piece-${n}.webp`,
  badge: null,
  left: null,
})
const SIX = [1, 2, 3, 4, 5, 6].map(piece)

const STORE: HomePlate = { kind: "store" }

/** The plate of a Kantha batch whose three photographs are the second, fourth and ninth pieces'. */
const BATCH: HomePlate = {
  kind: "batch",
  batch: "arrived-kantha",
  heading: "Kantha, unpacked on 11\u00a0December",
  lead: "35 pieces, from a craft of Birbhum, West Bengal.",
  photos: [2, 4, 9].map((n) => ({
    url: `http://localhost:9000/static/piece-${n}.webp`,
    alt: `Piece ${n} from the front`,
  })),
  craft: null,
}

/** Just in as the server draws it, by default as the first section with a photograph. */
const justIn = (pieces: readonly Piece[] = SIX, first = true) =>
  renderToStaticMarkup(<JustInSection pieces={pieces} first={first} />)

/** Every opening tag of one element in the markup. */
const tags = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`, "g")) ?? []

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
    expect(html).toContain(">35 pieces, from a craft of Birbhum, West Bengal.</p>")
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

describe("the plate's way into the craft", () => {
  it("follows See the new batch, with the count of every piece the craft has, to the craft's page", () => {
    const craft = { handle: "kantha", name: "Kantha", count: 40 }
    const html = renderToStaticMarkup(<Plate plate={{ ...BATCH, craft }} />)

    expect(
      [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)</g)].map(([, ...link]) => link)
    ).toEqual([
      ["/shop?batch=arrived-kantha", "See the new batch"],
      ["/crafts/kantha", "All 40 Kantha pieces"],
    ])
    // One haldi button: the craft's way is a link.
    expect(tags(html, "a").filter((link) => link.includes(" bg-haldi "))).toHaveLength(1)
  })
})

describe("Just in at the stall", () => {
  it("shows the pieces it is handed as cards, each named in an h3 under the section's h2", () => {
    const html = justIn()

    expect(html).toContain('<section aria-labelledby="just-in-heading"')
    expect(html).toMatch(/<h2 id="just-in-heading"[^>]*>Just in at the stall<\/h2>/)
    expect(tags(html, "h3")).toHaveLength(6)
    expect(html).toContain(">Piece 6</a>")
    expect(tags(html, "h2")).toHaveLength(1)
  })

  it("is four across from 768 px, and shows the fifth and sixth only from 640 to 767 px, where its rows are three across", () => {
    const html = justIn()
    const items = tags(html, "li")

    expect(items).toHaveLength(6)
    for (const item of items.slice(0, 4)) expect(item).not.toContain("hidden")
    for (const item of items.slice(4)) expect(item).toMatch(/max-sm:hidden md:hidden/)
    expect(html).toMatch(/<ul role="list" class="[^"]*sm:grid-cols-3 [^"]*md:grid-cols-4/)
    expect(html).toContain(
      'sizes="(min-width: 90rem) 310px, (min-width: 48rem) 22vw, (min-width: 40rem) 30vw, 44vw"'
    )
  })

  it("lets every photograph wait under a plate whose own fill the first screen", () => {
    const images = tags(justIn(SIX, false), "img")

    expect(images).toHaveLength(6)
    for (const image of images) expect(image).toMatch(/loading="lazy"(?!.*fetchPriority)/)
  })

  it("leaves out a card's arrival badge and its craft and district, since the section names its pieces as just in", () => {
    const html = justIn([
      { ...piece(1), badge: { kind: "arrived", label: "Arrived 11\u00a0Dec" }, left: 3 },
      { ...piece(2), badge: { kind: "made_to_order", label: "Made to order" } },
    ])

    expect(html).not.toContain("Arrived")
    expect(html).not.toContain("Kantha, Birbhum")
    expect(html).toContain(">Made to order</span>")
    expect(html).toContain(">3 left</span>")
  })

  it("fetches the first row's photographs first while the plate above them has none", () => {
    const images = tags(justIn(), "img")

    expect(images).toHaveLength(6)
    for (const image of images.slice(0, 2)) expect(image).toContain('fetchPriority="high"')
    for (const image of images.slice(2, 4))
      expect(image).toMatch(/loading="eager"(?!.*fetchPriority)/)
    // The fifth and sixth are hidden on a phone, and a hidden photograph that waits is never fetched.
    for (const image of images.slice(4)) expect(image).toContain('loading="lazy"')
  })

  it("leads to everything new twice: a link by the heading from 768 px, a pill under the pieces below it", () => {
    const html = justIn()
    const seeAll = [...html.matchAll(/<a href="([^"]*)" class="([^"]*)">See everything new</g)]

    expect(seeAll.map(([, href]) => href)).toEqual(["/shop", "/shop"])
    const [byHeading, underPieces] = seeAll.map(([, , classes]) => classes!.split(" "))
    expect(byHeading).toEqual(expect.arrayContaining(["hidden", "md:inline-flex"]))
    // A button's own inline-flex would show the link on a phone too, whatever comes after it.
    expect(byHeading).not.toContain("inline-flex")
    expect(underPieces).toEqual(expect.arrayContaining(["w-full", "md:hidden"]))
  })

  it("isn't on the page while the stall has no piece, so the home doesn't read as a closed shop", () => {
    expect(justIn([])).toBe("")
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
    expect(html).not.toContain("Kantha, Birbhum")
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

describe("the craft tiles", () => {
  const craft = (handle: CraftHandle, district: string, count: number): CraftRow => ({
    craft: craftByHandle(handle),
    count,
    district,
    place: `${district}, West Bengal`,
    summary: "",
    images: [photo(`${handle}-newest`)],
  })
  const FIVE = [
    craft("kantha", "Birbhum", 35),
    craft("sabai", "Jhargram", 14),
    craft("dokra", "Bankura", 11),
    craft("pattachitra", "Paschim Medinipur", 11),
    craft("chhau-mask-making", "Purulia", 1),
  ]
  /** The photograph the home chose for each, which needn't be the craft's newest. */
  const photos = new Map(FIVE.map(({ craft }) => [craft.handle, photo(craft.handle)]))
  const tiles = (rows: readonly CraftRow[] = FIVE) =>
    renderToStaticMarkup(<CraftTilesSection rows={rows} photos={photos} />)

  it("name each craft in the rows' order under Crafts of India, one link a craft, in English alone", () => {
    const html = tiles()

    expect(html).toMatch(/^<section aria-labelledby="crafts-heading"/)
    expect(html).toMatch(/<h2 id="crafts-heading"[^>]*>Crafts of India<\/h2>/)
    expect(
      [...html.matchAll(/<h3[^>]*><a href="([^"]*)"[^>]*>([^<]*)</g)].map(([, ...a]) => a)
    ).toEqual([
      ["/crafts/kantha", "Kantha"],
      ["/crafts/sabai", "Sabai"],
      ["/crafts/dokra", "Dokra"],
      ["/crafts/pattachitra", "Pattachitra"],
      ["/crafts/chhau-mask-making", "Chhau mask making"],
    ])
    expect(tags(html, "a")).toHaveLength(5)
    // The native name is the craft's own page's (DESIGN.md, Craft tiles).
    expect(html).not.toContain('lang="bn"')
  })

  it("say each craft's district and state, then its count on a line of its own", () => {
    const html = tiles()

    expect(html).toMatch(/<p[^>]*>Birbhum, West Bengal<br\/>35 pieces<\/p>/)
    expect(html).toMatch(/<p[^>]*>Purulia, West Bengal<br\/>1 piece<\/p>/)
  })

  it("show a square photograph each at the 24 px corner on a phone and the 16 px one from 640 px, with no words of its own", () => {
    const html = tiles()
    const images = tags(html, "img")

    expect(images).toHaveLength(5)
    // The one the home chose, so no photograph shows twice on it.
    expect(images[0]).toContain('src="https://media.localhost/kantha.webp"')
    // They stand under the plate and Just in, so each waits until it nears the screen.
    for (const image of images) {
      expect(image).toContain('alt=""')
      expect(image).toMatch(/loading="lazy"(?!.*fetchPriority)/)
    }
    expect(html.match(/<div class="[^"]*\baspect-square rounded-lg sm:rounded-md\b/g)).toHaveLength(
      5
    )
    expect(html.match(/<h3 class="[^"]*\btext-h2 sm:text-h3\b/g)).toHaveLength(5)
  })

  it("stand three across from 640 px and five from 1,024 px, 20 and 24 px apart", () => {
    const row = /<ul class="([^"]*)"/.exec(tiles())?.[1]?.split(" ")

    expect(row).toEqual(
      expect.arrayContaining(["sm:grid-cols-3", "sm:gap-x-5", "lg:grid-cols-5", "lg:gap-x-6"])
    )
  })

  it("aren't on the home while fewer than two crafts have pieces: one tile is no row of crafts", () => {
    expect(tiles(FIVE.slice(0, 1))).toBe("")
    expect(tiles([])).toBe("")
  })
})
