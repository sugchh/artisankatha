import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { PieceGallery } from "./piece-gallery"

// The gallery as the server writes it. Scrolling it by a swipe, the scrollbar and the arrow keys
// needs a browser: product.spec.ts's case "a piece's photographs sit in one row" checks them.
// getImageProps reads the build's image settings, which a test doesn't have, so a stand-in hands
// back what it was asked for, and each img shows its alt, its loading and its priority.
vi.mock("next/image", () => ({
  getImageProps: vi.fn((asked: object) => ({ props: asked })),
}))

const TITLE = "Sky Blue Floral Diary"
const PHOTOS = ["diary-front.webp", "diary-open.webp", "diary-back.webp"]

const draw = (photos: readonly string[]) =>
  renderToStaticMarkup(<PieceGallery photos={photos} title={TITLE} />)

/** Every value one attribute takes on the markup's tags of one name, in order. */
const values = (markup: string, tag: string, name: string) =>
  [...markup.matchAll(new RegExp(`<${tag} [^>]*?\\b${name}="([^"]*)"`, "g"))].map(
    (match) => match[1]
  )

describe("a piece's gallery", () => {
  it("holds every photograph in one row the keyboard reaches, a slide each, named by its place", () => {
    const markup = draw(PHOTOS)

    expect(markup).toContain(
      '<section aria-roledescription="carousel" aria-label="Photos" tabindex="0" '
    )
    expect(values(markup, "div", "aria-roledescription")).toEqual(["slide", "slide", "slide"])
    expect(values(markup, "div", "aria-label")).toEqual(["1 of 3", "2 of 3", "3 of 3"])
    expect(values(markup, "img", "src")).toEqual(PHOTOS)
  })

  it("fetches the first photograph first, and the others, out of sight, later", () => {
    const markup = draw(PHOTOS)

    expect(values(markup, "img", "loading")).toEqual(["eager", "lazy", "lazy"])
    expect(values(markup, "img", "fetchPriority")).toEqual(["high", "low", "low"])
    expect(values(markup, "img", "alt")).toEqual([TITLE, TITLE, TITLE])
    // React writes a preload link ahead of a photograph that loads at once: the first alone.
    expect(values(markup, "link", "href")).toEqual([PHOTOS[0]])
  })

  it("shows a single photograph alone, with no row to scroll", () => {
    const markup = draw(["diary-front.webp"])

    expect(markup).not.toContain("<section")
    expect(markup).not.toContain("tabindex")
    expect(values(markup, "img", "alt")).toEqual([TITLE])
    expect(values(markup, "img", "fetchPriority")).toEqual(["high"])
  })

  it("shows the empty khadi well for a piece with no photograph", () => {
    expect(draw([])).toBe('<div class="aspect-piece rounded-md bg-khadi"></div>')
  })
})
