import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { GalleryViewer } from "./gallery-viewer"

// The lightbox drawn open, with Base UI's Dialog parts replaced by plain elements: a portal draws
// nothing on the server. Its swipes, its zoom, its focus and its layout need a browser:
// product.spec.ts's case "View larger …" checks them. getImageProps hands back what it was asked for, as in
// piece-gallery.test.tsx.
vi.mock("next/image", () => ({
  getImageProps: vi.fn((asked: object) => ({ props: asked })),
}))
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <>{children}</>,
  DialogContent: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogClose: (props: ComponentProps<"button">) => <button type="button" {...props} />,
}))

const TITLE = "Sky Blue Floral Diary"
const PHOTOS = ["diary-front.webp", "diary-open.webp", "diary-back.webp"]

const draw = (start = 0, photos: readonly string[] = PHOTOS) =>
  renderToStaticMarkup(
    <GalleryViewer
      photos={photos}
      title={TITLE}
      start={start}
      open
      onOpenChange={() => {}}
      opener={{ current: null }}
    />
  )

/** Every value one attribute takes on the markup's tags of one name, in order. */
const values = (markup: string, tag: string, name: string) =>
  [...markup.matchAll(new RegExp(`<${tag} [^>]*?\\b${name}="([^"]*)"`, "g"))].map(
    (match) => match[1]
  )

describe("the gallery's lightbox", () => {
  it("names itself by the piece and draws each photograph once, with no thumbnails and no hint", () => {
    const markup = draw()

    expect(markup).toContain(`<h2>${TITLE}</h2>`)
    expect(values(markup, "img", "src")).toEqual(PHOTOS)
    expect(values(markup, "img", "alt")).toEqual([TITLE, TITLE, TITLE])
    expect(values(markup, "button", "aria-label")).not.toContain("View larger")
    // No hint under the photograph: the dots and a swipe need no words (ADR 0069).
    expect(markup).not.toContain("Swipe")
  })

  it("opens on the photograph the gallery showed: its place in the status, the one region", () => {
    const markup = draw(2)

    expect(markup).toContain('<p role="status" class="text-small font-medium text-jute">')
    expect(markup).toContain('<span class="sr-only">Photo </span>3 of 3</p>')
    // The photograph shown is the one region the focus reaches. The others are hidden till shown.
    expect(values(markup, "div", "role")).toEqual(["dialog", "region"])
    expect(markup).toMatch(/<div role="region" aria-label="Photo 3 of 3" tabindex="0"/)
    expect(values(markup, "div", "aria-hidden")).toEqual(["true", "true"])
  })

  it("loads the photograph shown and its neighbours at once, and the rest on the way", () => {
    expect(values(draw(0), "img", "loading")).toEqual(["eager", "eager", "lazy"])
    expect(values(draw(2), "img", "loading")).toEqual(["lazy", "eager", "eager"])
  })

  it("pages a phone with a dot for each photograph, the one it opened on marked", () => {
    const dots = (markup: string) =>
      [...markup.matchAll(/<button [^>]*aria-label="Photo (\d) of 3"[^>]*>/g)].map((dot) => [
        dot[1],
        /aria-current="true"/.test(dot[0]),
      ])

    expect(dots(draw(1))).toEqual([
      ["1", false],
      ["2", true],
      ["3", false],
    ])
  })

  it("disables Previous on the first photograph and Next on the last, and names Close", () => {
    const disabled = (markup: string, name: string) =>
      new RegExp(`<button [^>]*aria-label="${name}" aria-disabled="true"`).test(markup)

    expect(disabled(draw(0), "Previous photo")).toBe(true)
    expect(disabled(draw(0), "Next photo")).toBe(false)
    expect(disabled(draw(2), "Previous photo")).toBe(false)
    expect(disabled(draw(2), "Next photo")).toBe(true)
    expect(draw()).toMatch(/<button type="button" aria-label="Close" class="[^"]*">/)
  })

  it("zooms by Zoom out and Zoom in from 768 px, and opens whole, where Zoom out is disabled", () => {
    const zoom = [...draw().matchAll(/<button [^>]*aria-label="(Zoom (?:out|in))"[^>]*>/g)]

    expect(zoom.map((button) => button[1])).toEqual(["Zoom out", "Zoom in"])
    expect(zoom.map((button) => /aria-disabled="true"/.test(button[0]))).toEqual([true, false])
    // A phone pinches and double taps instead (ADR 0072).
    expect(zoom.every((button) => /class="[^"]*\bhidden md:inline-flex\b/.test(button[0]))).toBe(
      true
    )
  })

  it("draws the photograph shown whole under the zoom-in cursor, and keeps a pinch for itself", () => {
    const markup = draw()
    const region = markup.match(/<div role="region"[^>]*>/)?.[0] ?? ""

    expect(region).toMatch(/\bcursor-zoom-in\b/)
    // A finger still pans, and the browser never zooms the page under the photograph (ADR 0072).
    expect(region).toMatch(/\btouch-pan-x touch-pan-y\b/)
    expect(values(markup, "img", "style")).toEqual([])
    expect(new Set(values(markup, "img", "sizes"))).toEqual(
      new Set(["(min-width: 48rem) 620px, calc(100vw - 1.5rem)"])
    )
  })

  it("gives a piece with one photograph no place, no dots and no arrows: Close and the zoom", () => {
    const markup = draw(0, PHOTOS.slice(0, 1))

    expect(values(markup, "img", "src")).toEqual(PHOTOS.slice(0, 1))
    expect(markup).toMatch(/<div role="region" aria-label="Photo 1 of 1" tabindex="0"/)
    expect(markup).not.toContain('role="status"')
    expect(values(markup, "button", "aria-label")).toEqual(["Zoom out", "Zoom in", "Close"])
  })
})
