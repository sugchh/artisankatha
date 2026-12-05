import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { PieceGallery } from "./piece-gallery"

// The gallery as the server writes it, its island included. Scrolling the row, and what a dot, a
// thumbnail, the status and the lightbox do once the island runs, need a browser: product.spec.ts's
// cases "a piece's photographs sit in one row", "the gallery's dots on a phone …" and "View larger
// …" check them.
// getImageProps reads the build's image settings, which a test doesn't have, so a stand-in hands
// back what it was asked for, and each img shows its alt, its width, its loading and its priority.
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

/** The row's own markup, inside its section. */
const rowOf = (markup: string) => markup.match(/<section [^>]*>(.*)<\/section>/)?.[1] ?? ""

describe("a piece's gallery", () => {
  it("holds every photograph in one row the keyboard reaches, a slide each, named by its place", () => {
    const markup = draw(PHOTOS)

    expect(markup).toContain(
      '<section aria-roledescription="carousel" aria-label="Photos" tabindex="0" '
    )
    const row = rowOf(markup)
    expect(values(row, "div", "aria-roledescription")).toEqual(["slide", "slide", "slide"])
    expect(values(row, "div", "aria-label")).toEqual(["1 of 3", "2 of 3", "3 of 3"])
    expect(values(row, "img", "src")).toEqual(PHOTOS)
  })

  it("fetches the first photograph first, and the others, out of sight, later", () => {
    const markup = draw(PHOTOS)
    const row = rowOf(markup)

    expect(values(row, "img", "loading")).toEqual(["eager", "lazy", "lazy"])
    expect(values(row, "img", "fetchPriority")).toEqual(["high", "low", "low"])
    expect(values(row, "img", "alt")).toEqual([TITLE, TITLE, TITLE])
    // React writes a preload link ahead of a photograph that loads at once: the first alone.
    expect(values(markup, "link", "href")).toEqual([PHOTOS[0]])
  })

  it("names a thumbnail's button and a dot by the photograph's place, the first marked as shown", () => {
    const markup = draw(PHOTOS)
    const names = ["Photo 1 of 3", "Photo 2 of 3", "Photo 3 of 3"]
    const views = Array.from(PHOTOS, () => `View larger: ${TITLE}`)

    // The thumbnails' column from 1,024 px, the photographs, the dots below 640 px, and the
    // thumbnails' row between. "View larger" is named by its words.
    expect(values(markup, "button", "aria-label")).toEqual([...names, ...views, ...names, ...names])
    expect(values(markup, "button", "aria-current")).toEqual(["true", "true", "true"])
    // Each thumbnail twice, 64 px wide and lazy, with no alt of its own: its button names it.
    const thumbnails = markup.replace(rowOf(markup), "")
    expect(values(thumbnails, "img", "src")).toEqual([...PHOTOS, ...PHOTOS])
    expect(new Set(values(thumbnails, "img", "width"))).toEqual(new Set(["64"]))
    expect(new Set(values(thumbnails, "img", "loading"))).toEqual(new Set(["lazy"]))
    expect(new Set(values(thumbnails, "img", "alt"))).toEqual(new Set([""]))
  })

  it("opens the lightbox from View larger and from each photograph, the photographs out of the tab order", () => {
    const markup = draw(PHOTOS)
    const row = rowOf(markup)

    expect(markup).toMatch(
      /<button type="button" aria-haspopup="dialog" class="[^"]*">View larger<\/button>/
    )
    expect(values(row, "button", "aria-haspopup")).toEqual(["dialog", "dialog", "dialog"])
    expect(values(row, "button", "tabindex")).toEqual(["-1", "-1", "-1"])
    // Each photograph is still drawn inside its slide, now inside its button.
    expect(values(row, "img", "src")).toEqual(PHOTOS)
  })

  it("sets each photograph in a square well, a piece with one photograph too", () => {
    const wells = (markup: string) =>
      markup.match(/<span class="block aspect-square">(?:<link [^>]*>)?<img /g)?.length ?? 0

    expect(wells(draw(PHOTOS))).toBe(3)
    expect(wells(draw(PHOTOS.slice(0, 1)))).toBe(1)
  })

  it("says nothing in its status as the page opens", () => {
    expect(draw(PHOTOS)).toContain('<p role="status" class="sr-only"></p>')
  })

  it("shows a single photograph alone, with no row, dot or thumbnail, and opens it larger", () => {
    const markup = draw(PHOTOS.slice(0, 1))

    expect(markup).not.toContain("<section")
    expect(markup).not.toContain('role="status"')
    expect(values(markup, "img", "alt")).toEqual([TITLE])
    expect(values(markup, "img", "fetchPriority")).toEqual(["high"])
    // The photograph and "View larger" open the lightbox, as in a gallery of more.
    expect(values(markup, "button", "aria-label")).toEqual([`View larger: ${TITLE}`])
    expect(values(markup, "button", "aria-haspopup")).toEqual(["dialog", "dialog"])
    expect(values(markup, "button", "tabindex")).toEqual(["-1"])
    expect(markup).toMatch(
      /<button type="button" aria-haspopup="dialog" class="[^"]*">View larger<\/button>/
    )
  })

  it("shows an empty square khadi well for a piece with no photograph", () => {
    expect(draw([])).toBe(
      '<div class="sm:max-lg:max-w-[min(60svh,40rem)]"><div class="aspect-square rounded-md bg-khadi"></div></div>'
    )
  })
})
