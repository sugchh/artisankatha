import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { describe, expect, it, vi } from "vitest"

import { photo, typeValue } from "@/lib/catalogue.fixtures"

import { TypeRail } from "./type-rail"

// The Shop by type rail as the server draws it (DESIGN.md, Shop by type; Issue 262). Which tiles a
// row shows is lib/type-rail.test.ts's question. Here the width each tile's classes ask for is held
// to the size the tiles are drawn at, and read as a browser reads it at a screen of each margin. The
// browser itself is asked at every width the Issue names (tests/e2e/browse/type-rail.spec.ts).

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: UrlObject }) => (
    <a href={`${href.pathname}${href.search ?? ""}`} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))

const NAMES = [
  "Saree",
  "Diary",
  "Spectacle case",
  "Basket",
  "Hand fan",
  "Tray",
  "Wall hanging",
  "Mask",
  "Figurine",
  "Cushion cover",
  "Bedspread",
  "Jewellery set",
  "Stole",
  "Hat",
]

/** The first so many of the stall's fourteen item types, in the answer's order. */
const stall = (count = NAMES.length) =>
  NAMES.slice(0, count).map((label) => {
    const type = typeValue(label, 3)
    return { ...type, images: [photo(`${type.key}-1`), photo(`${type.key}-2`)] }
  })

const draw = (props: Partial<ComponentProps<typeof TypeRail>> = {}) =>
  renderToStaticMarkup(<TypeRail types={stall()} marked={null} {...props} />)

const items = (html: string) => html.match(/<li\b.*?<\/li>/g) ?? []
const classOf = (html: string) => /class="([^"]*)"/.exec(html)?.[1]?.split(" ") ?? []
const nameOf = (item: string) => /<span[^>]*>([^<]+)<\/span><\/(?:a|button)>/.exec(item)?.[1]

/**
 * The names a row shows on a screen of this width, read from each tile's classes as a browser
 * reads them: a container query's width is in rem of the root's own text size, and the page's
 * margins grow with it too.
 */
function shownAt(html: string, screen: number, rem = 16) {
  const phone = screen < 768
  const margin = (screen < 768 ? 1.25 : screen < 1024 ? 2 : screen < 1440 ? 2.5 : 4) * rem
  const row = Math.min(screen - 2 * margin, 82 * rem)
  const holds = (name: string) => {
    const [, media, width] = /^(max-md|md):@min-\[([\d.]+)rem\]:/.exec(name) ?? []
    return (media === "max-md") === phone && row >= Number(width) * rem
  }
  return items(html)
    .filter((item) => {
      const classes = classOf(item)
      const queried = (display: string) =>
        classes.some((name) => name.endsWith(`]:${display}`) && holds(name))
      return classes.includes("hidden") ? queried("block") : !queried("hidden")
    })
    .map(nameOf)
}

describe("the Shop by type rail", () => {
  it("is a navigation named Shop by type, each tile a link to the shop's listing of its type", () => {
    const html = draw({ types: stall(3) })

    expect(html).toMatch(/^<nav aria-label="Shop by type"/)
    expect([...html.matchAll(/<a href="([^"]*)"/g)].map(([, href]) => href)).toEqual([
      "/shop?type=saree",
      "/shop?type=diary",
      "/shop?type=spectacle-case",
    ])
    expect(items(html).map(nameOf)).toContain("Spectacle case")
    expect(html).not.toContain("New in")
  })

  it.each([
    [320, 2],
    [430, 4],
    [768, 6],
    [1024, 8],
    [1440, 12],
  ])("shows on a screen of %i px the %i types sold most, then All types", (screen, count) => {
    expect(shownAt(draw(), screen)).toEqual([...NAMES.slice(0, count), "All types"])
  })

  // A width written wrong, or left out, would hide a tile from every row that should show it.
  it.each(Array.from({ length: 12 }, (_, index) => index + 2))(
    "shows a tile, or hides All types, from the width that holds %i: 5n - 1.5 rem, and 6.5n - 2.5 rem from 768 px",
    (n) => {
      const queries = (item: string | undefined) =>
        classOf(item ?? "").filter((name) => name.includes("@min-["))
      // Below 768 px no row is as wide as ten tiles.
      const widths = [
        ...(n < 10 ? [`max-md:@min-[${5 * n - 1.5}rem]`] : []),
        `md:@min-[${6.5 * n - 2.5}rem]`,
      ]
      // Of fourteen types, the one that needs n tiles is the one before last in a row of n.
      expect(queries(items(draw())[n - 2])).toEqual(widths.map((width) => `${width}:block`))
      // All types goes once the row holds every one of n types.
      expect(queries(items(draw({ types: stall(n) })).at(-1))).toEqual(
        widths.map((width) => `${width}:hidden`)
      )
    }
  )

  it("gives a marked type the row has no place for its last place before All types", () => {
    const html = draw({ marked: "hat" })

    expect(shownAt(html, 320)).toEqual(["Saree", "Hat", "All types"])
    expect(shownAt(html, 375)).toEqual(["Saree", "Diary", "Hat", "All types"])
    expect(shownAt(html, 1440)).toEqual([...NAMES.slice(0, 11), "Hat", "All types"])
  })

  it("shows the one type left over in place of All types, and no All types for a list that fits", () => {
    const six = NAMES.slice(0, 6)
    expect(shownAt(draw({ types: stall(6) }), 1024)).toEqual(six)
    expect(shownAt(draw({ types: stall(7) }), 768)).toEqual(NAMES.slice(0, 7))
    expect(shownAt(draw({ types: stall(5) }), 430)).toEqual(NAMES.slice(0, 5))
    expect(shownAt(draw({ types: stall(5) }), 375)).toEqual([
      "Saree",
      "Diary",
      "Spectacle case",
      "All types",
    ])
    expect(draw({ types: stall(1) })).not.toContain("All types")
  })

  it("shows fewer with the text enlarged, so the row stays inside a phone's screen", () => {
    expect(shownAt(draw(), 390, 24)).toEqual(["Saree", "Diary", "All types"])
    expect(shownAt(draw(), 360, 24)).toEqual(["Saree", "All types"])
    expect(shownAt(draw(), 360, 32)).toEqual(["Saree", "All types"])
    expect(shownAt(draw(), 320, 32)).toEqual(["All types"])
  })

  it("marks its type with aria-current, and every tile carries the classes the mark hangs on", () => {
    const html = draw({ marked: "diary" })
    const links = html.match(/<a\b[^>]*>/g) ?? []

    expect(links.filter((link) => link.includes('aria-current="page"'))).toEqual([
      expect.stringContaining('href="/shop?type=diary"'),
    ])
    expect(new Set(links.map((link) => classOf(link).join(" "))).size).toBe(1)
    expect(draw()).not.toContain("aria-current")
  })

  it("fetches the two photographs every screen shows at once at low priority, and lets the rest wait", () => {
    const images = draw().match(/<img\b[^>]*>/g) ?? []

    expect(images).toHaveLength(12)
    // Each is its type's newest, at the tile's own width with no sizes, so the browser picks
    // between one and two pixels a point. Its alt is empty: the name under it says it.
    expect(images[0]).toContain('src="https://media.localhost/saree-1.webp" alt="" width="64"')
    for (const image of images) expect(image).not.toContain("sizes=")
    for (const image of images.slice(0, 2))
      expect(image).toContain('loading="eager" fetchPriority="low"')
    for (const image of images.slice(2))
      expect(image).toContain('loading="lazy" fetchPriority="low"')
  })

  it("fetches a marked type's photograph at once, in place of the second", () => {
    const eager = (draw({ marked: "hat" }).match(/<img\b[^>]*>/g) ?? []).filter((image) =>
      image.includes('loading="eager"')
    )
    expect(eager).toEqual([
      expect.stringContaining("saree-1.webp"),
      expect.stringContaining("hat-1.webp"),
    ])
  })

  it("keeps a type's place and name when none of its pieces has a photograph", () => {
    const [saree, diary] = stall(2)
    const html = draw({ types: [{ ...saree!, images: [] }, diary!] })

    expect(items(html).map(nameOf)).toEqual(["Saree", "Diary", "All types"])
    expect(html.match(/<img\b/g)).toHaveLength(1)
  })

  it("draws every type's photograph at 4:5, as a card does, and All types in the same shape", () => {
    const heads = items(draw()).map((item) => classOf(/<span[^>]*>/.exec(item)?.[0] ?? ""))

    expect(heads).toHaveLength(NAMES.slice(0, 12).length + 1)
    for (const head of heads) {
      expect(head).toEqual(expect.arrayContaining(["h-17.5", "w-14", "md:h-20", "md:w-16"]))
    }
  })

  it("opens All types from a button, and holds none of the sheet's tiles in the page", () => {
    const html = draw()
    const button = html.match(/<button\b.*?<\/button>/)?.[0] ?? ""

    expect(button).toMatch(/^<button type="button" aria-haspopup="dialog" aria-expanded="false"/)
    expect(button).toContain("lucide-layout-grid")
    expect(button).toContain(">All types</span>")
    // Stole and Hat have no tile in the row, so their names are nowhere until the sheet opens.
    expect(html).not.toContain("Stole")
    expect(html).not.toContain("hat-1.webp")
  })

  it("draws nothing while the stall has no type, or the types couldn't be read", () => {
    expect(draw({ types: [] })).toBe("")
  })
})
