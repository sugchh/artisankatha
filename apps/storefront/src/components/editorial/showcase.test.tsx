import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { Showcase } from "./showcase"

// The section any craft can take: words and one way in, joined to four photographs by its thread.
// The home's plate, which heads its page with it, is tested in sections.test.tsx.

vi.mock("next/link", () => ({
  default: ({ href, className, children }: ComponentProps<"a">) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))

const photo = (name: string) => ({
  url: `http://localhost:9000/static/${name}.webp`,
  alt: `The ${name} from the front`,
})
const DOKRA = {
  id: "dokra-showcase",
  heading: "Dokra from Bankura",
  lead: "58 pieces, cast in brass by the lost-wax method.",
  action: { label: "See the dokra", href: "/crafts/dokra" },
  photos: ["ravana", "hair-pin", "pendant", "elephant"].map(photo),
  craft: "dokra",
}
const draw = (props: Partial<ComponentProps<typeof Showcase>> = {}) =>
  renderToStaticMarkup(<Showcase {...DOKRA} {...props} />)
const tags = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`, "g")) ?? []

describe("a showcase", () => {
  it("names its section by its heading and leads to the pieces, for whichever craft it is handed", () => {
    const html = draw()

    expect(html).toMatch(/^<section aria-labelledby="dokra-showcase"/)
    expect(html).toMatch(/<h2 id="dokra-showcase"[^>]*>Dokra from Bankura<\/h2>/)
    expect(html).toContain(">58 pieces, cast in brass by the lost-wax method.</p>")
    expect(
      [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)</g)].map(([, ...link]) => link)
    ).toEqual([["/crafts/dokra", "See the dokra"]])
    expect(tags(html, "img").map((image) => image.match(/alt="([^"]*)"/)![1])).toEqual([
      "The ravana from the front",
      "The hair-pin from the front",
      "The pendant from the front",
      "The elephant from the front",
    ])
  })

  it("inside a page leaves the h1, the haldi button and the first fetch to the page's head", () => {
    const html = draw()

    expect(html).not.toContain("<h1")
    expect(tags(html, "a")[0]).not.toMatch(/\bbg-haldi\b/)
    for (const image of tags(html, "img"))
      expect(image).toMatch(/loading="lazy"(?!.*fetchPriority)/)
    expect(html).not.toContain('rel="preload"')
  })

  it("as the page's head takes the h1 and the haldi button, and fetches its lead first", () => {
    const html = draw({ head: true })

    expect(html).toMatch(/<h1 id="dokra-showcase"[^>]*>Dokra from Bankura<\/h1>/)
    expect(tags(html, "a")[0]).toMatch(/\bbg-haldi\b/)
    const [lead, second, third, fourth] = tags(html, "img")
    expect(lead).toMatch(/loading="eager" fetchPriority="high"/)
    for (const image of [second, third]) expect(image).toMatch(/loading="eager"(?!.*fetchPriority)/)
    // A phone hides the fourth, and a hidden photograph that waits is never fetched.
    expect(fourth).toMatch(/loading="lazy"(?!.*fetchPriority)/)
  })

  it("carries a second way in only when it is handed one", () => {
    const html = draw({ more: { label: "All 58 dokra pieces", href: "/shop?craft=dokra" } })

    expect(
      [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)</g)].map(([, ...link]) => link)
    ).toEqual([
      ["/crafts/dokra", "See the dokra"],
      ["/shop?craft=dokra", "All 58 dokra pieces"],
    ])
  })

  it("stands as words alone while it has no photograph, and shows one with no thread to join it", () => {
    const words = draw({ photos: [] })
    expect(words).toContain("Dokra from Bankura")
    expect(words).not.toContain("<img")
    expect(words).not.toContain("<svg")

    const alone = draw({ photos: DOKRA.photos.slice(0, 1) })
    expect(tags(alone, "img")).toHaveLength(1)
    expect(alone).not.toContain("<svg")
  })
})

describe("the maker's thread", () => {
  const thread = (craft: string | null) => draw({ craft }).match(/<svg.*<\/svg>/)![0]

  it("is drawn as its craft is made: kantha's, dokra's, and the mark's stitch for every other", () => {
    expect(new Set(["kantha", "dokra", "sabai"].map(thread)).size).toBe(3)
    expect(thread("pattachitra")).toBe(thread("sabai"))
    expect(thread(null)).toBe(thread("sabai"))
  })

  it("is hidden from a screen reader, once for each of the three ways the photographs stand", () => {
    const drawings = tags(thread("kantha"), "svg")

    expect(drawings).toHaveLength(3)
    for (const drawing of drawings) expect(drawing).toContain('aria-hidden="true"')
  })
})
