import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { Piece } from "@/lib/piece"

import { SimilarPieces } from "./similar-pieces"

// "Similar pieces" under a piece's page, as the server draws it. The old store's case for it is in
// product-page.test.tsx, which comes with slice 28 (ADR 0052). As in sections.test.tsx, a plain
// link stands in for next/link, and getImageProps hands back what it was asked for.
vi.mock("next/link", () => ({
  default: ({ href, className, children }: ComponentProps<"a">) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))

const piece = (n: number): Piece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  price: toPaise(1250),
  photo: `http://localhost:9000/static/piece-${n}.webp`,
})

/** The row as the server draws it for the first `count` of four pieces. */
const row = (count: number) =>
  renderToStaticMarkup(<SimilarPieces pieces={[1, 2, 3, 4].slice(0, count).map(piece)} />)

describe("SimilarPieces", () => {
  it("draws nothing for fewer than three pieces", () => {
    expect(row(0)).toBe("")
    expect(row(2)).toBe("")
  })

  it("is a section named by its h2, each card's name an h3 under it, from three pieces", () => {
    const three = row(3)
    expect(three).toMatch(/^<section aria-labelledby="similar-heading"/)
    expect(three).toContain(
      '<h2 id="similar-heading" class="text-h2 text-kajal">Similar pieces</h2>'
    )
    expect(three.match(/<h3/g)).toHaveLength(3)
  })

  it("keeps to one row: the third card hides below 640 px, and the fourth below 1,024 px", () => {
    const cells = row(4).match(/<li class="[^"]*"/g) ?? []
    expect(cells).toHaveLength(4)
    expect(cells.slice(0, 2).join(" ")).not.toContain("hidden")
    expect(cells[2]).toContain(" max-sm:hidden")
    expect(cells[3]).toContain(" max-lg:hidden")
  })

  it("lets every photograph wait until it nears the screen, with no priority of its own", () => {
    const four = row(4)
    expect(four.match(/<img[^>]*loading="lazy"/g)).toHaveLength(4)
    expect(four).not.toMatch(/fetchpriority/i)
  })
})
