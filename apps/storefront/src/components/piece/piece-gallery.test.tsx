import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { GalleryPhoto } from "@/lib/product"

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
const URLS = ["diary-front.webp", "diary-open.webp", "diary-back.webp"]
const LABELS = ["The whole piece.", "Up close.", "The reverse."]
/** Each photograph with its own alt text, its role and its caption, as galleryPhotos gives them. */
const PHOTOS: GalleryPhoto[] = URLS.map((url, index) => ({
  url,
  alt: `${TITLE}, ${LABELS[index]}`,
  label: LABELS[index]!,
  caption: LABELS[index]!,
  batch: false,
}))
const ALTS = PHOTOS.map(({ alt }) => alt)

const draw = (photos: readonly GalleryPhoto[]) =>
  renderToStaticMarkup(<PieceGallery photos={photos} title={TITLE} />)

/** Every value one attribute takes on the markup's tags of one name, in order. */
const values = (markup: string, tag: string, name: string) =>
  [...markup.matchAll(new RegExp(`<${tag} [^>]*?\\b${name}="([^"]*)"`, "g"))].map(
    (match) => match[1]
  )

/** View larger: a button named by its words, after lucide's Maximize drawing, hidden from a screen reader. */
const VIEW_LARGER =
  /<button type="button" aria-haspopup="dialog" class="[^"]*"><svg [^>]*\bwidth="20"[^>]*\baria-hidden="true"[^>]*><path d="M15 3h6v6"[^>]*><\/path>(<path [^>]*><\/path>){3}<\/svg>View larger<\/button>/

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
    expect(values(row, "img", "src")).toEqual(URLS)
  })

  it("fetches the first photograph first, and the others, out of sight, later", () => {
    const markup = draw(PHOTOS)
    const row = rowOf(markup)

    expect(values(row, "img", "loading")).toEqual(["eager", "lazy", "lazy"])
    expect(values(row, "img", "fetchPriority")).toEqual(["high", "low", "low"])
    // Each photograph is described by its own alt text, from its note (ADR 0114).
    expect(values(row, "img", "alt")).toEqual(ALTS)
    // React writes a preload link ahead of a photograph that loads at once: the first alone.
    expect(values(markup, "link", "href")).toEqual([URLS[0]])
  })

  it("names a thumbnail's button by the photograph's role and place, a dot by its place, the first marked as shown", () => {
    const markup = draw(PHOTOS)
    const places = ["Photo 1 of 3", "Photo 2 of 3", "Photo 3 of 3"]
    const names = places.map((place, index) => `${LABELS[index]} ${place}`)
    const views = ALTS.map((alt) => `View larger: ${alt}`)

    // The thumbnails' column from 1,024 px, the photographs, the dots below 640 px, and the
    // thumbnails' row between. "View larger" is named by its words.
    expect(values(markup, "button", "aria-label")).toEqual([
      ...names,
      ...views,
      ...places,
      ...names,
    ])
    expect(values(markup, "button", "aria-current")).toEqual(["true", "true", "true"])
    // Each thumbnail twice, 64 px wide and lazy, with no alt of its own: its button names it.
    const thumbnails = markup.replace(rowOf(markup), "")
    expect(values(thumbnails, "img", "src")).toEqual([...URLS, ...URLS])
    expect(new Set(values(thumbnails, "img", "width"))).toEqual(new Set(["64"]))
    expect(new Set(values(thumbnails, "img", "loading"))).toEqual(new Set(["lazy"]))
    expect(new Set(values(thumbnails, "img", "alt"))).toEqual(new Set([""]))
  })

  it("opens the lightbox from View larger and from each photograph, the photographs out of the tab order", () => {
    const markup = draw(PHOTOS)
    const row = rowOf(markup)

    expect(markup).toMatch(VIEW_LARGER)
    expect(values(row, "button", "aria-haspopup")).toEqual(["dialog", "dialog", "dialog"])
    expect(values(row, "button", "tabindex")).toEqual(["-1", "-1", "-1"])
    // Each photograph is still drawn inside its slide, now inside its button.
    expect(values(row, "img", "src")).toEqual(URLS)
  })

  it("sets each photograph in a 4:5 well, a piece with one photograph too", () => {
    const wells = (markup: string) =>
      markup.match(/<span class="block aspect-piece">(?:<link [^>]*>)?<img /g)?.length ?? 0

    expect(wells(draw(PHOTOS))).toBe(3)
    expect(wells(draw(PHOTOS.slice(0, 1)))).toBe(1)
  })

  it("says nothing in its status as the page opens, inside the figure's caption", () => {
    expect(draw(PHOTOS)).toMatch(
      /<figcaption [^>]*><span class="grid"><span class="\[grid-area:1\/1\]">The whole piece\. <span role="status" class="sr-only"><\/span><\/span>(<span aria-hidden="true" data-caption="[^"]*" class="[^"]*"><\/span>){2}<\/span><\/figcaption><\/figure>/
    )
  })

  it("shows a single photograph alone, with no row, dot or thumbnail, and opens it larger", () => {
    const markup = draw(PHOTOS.slice(0, 1))

    expect(markup).not.toContain("<section")
    expect(markup).not.toContain('role="status"')
    expect(values(markup, "img", "alt")).toEqual([ALTS[0]])
    expect(values(markup, "img", "fetchPriority")).toEqual(["high"])
    // The photograph and View larger open the lightbox, as in a gallery of more.
    expect(values(markup, "button", "aria-label")).toEqual([`View larger: ${ALTS[0]}`])
    // A figure as a gallery of more, its caption the last child.
    expect(markup).toMatch(
      /<figcaption [^>]*><span class="grid"><span class="\[grid-area:1\/1\]">The whole piece\. <\/span><\/span><\/figcaption><\/figure>/
    )
    expect(values(markup, "button", "aria-haspopup")).toEqual(["dialog", "dialog"])
    expect(values(markup, "button", "tabindex")).toEqual(["-1"])
    expect(markup).toMatch(VIEW_LARGER)
  })

  it("captions the photograph shown, a small batch's caption led by the camera", () => {
    expect(draw(PHOTOS)).toContain('<span class="[grid-area:1/1]">The whole piece. <span')
    const batch = PHOTOS.map((photo) => ({ ...photo, caption: "The batch.", batch: true }))
    expect(draw(PHOTOS)).not.toContain("lucide-camera")
    expect(draw(batch)).toMatch(
      /lucide-camera[^>]*>.*?<\/svg><span class="grid"><span class="\[grid-area:1\/1\]">The batch\. <span/
    )
    expect(draw(batch.slice(0, 1))).toMatch(
      /lucide-camera[^>]*>.*?<\/svg><span class="grid"><span class="\[grid-area:1\/1\]">The batch\. <\/span>/
    )
  })

  // From 640 to 1,023 px alone, where the buy column comes under it: 60 percent of the screen, or
  // 40rem. From 1,024 px it fills its half of the page (ADR 0183).
  it("holds the photograph's height to the screen's on a tablet alone", () => {
    const box = (photos: readonly GalleryPhoto[]) => /<div class="([^"]*)"/.exec(draw(photos))?.[1]

    for (const photos of [PHOTOS, PHOTOS.slice(0, 1), []]) {
      expect(box(photos)).toBe("sm:max-lg:max-w-[calc(min(60svh,40rem)*4/5)]")
    }
  })

  it("shows an empty 4:5 khadi well for a piece with no photograph", () => {
    expect(draw([])).toMatch(
      /^<div class="[^"]*"><div class="aspect-piece rounded-md bg-khadi"><\/div><\/div>$/
    )
  })
})
