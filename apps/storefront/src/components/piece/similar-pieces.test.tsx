import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { Piece } from "@/lib/piece"

import { SimilarPieces } from "./similar-pieces"

// "Similar pieces" under a piece's page, as the server draws it. The old store's case for it is in
// product-page.test.tsx. As in sections.test.tsx, a plain link stands in for next/link, and
// getImageProps hands back what it was asked for.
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
  craftLine: "Kantha, Birbhum",
  price: toPaise(1250),
  photo: `http://localhost:9000/static/piece-${n}.webp`,
  badge: null,
  left: null,
})

/** The row as the server draws it for the first `count` of five pieces. */
const row = (count: number) =>
  renderToStaticMarkup(<SimilarPieces pieces={[1, 2, 3, 4, 5].slice(0, count).map(piece)} />)

describe("SimilarPieces", () => {
  it("draws nothing with no similar piece", () => {
    expect(row(0)).toBe("")
  })

  it("is a section named by its h2, each card's name an h3 under it, from one piece (ADR 0181)", () => {
    for (const count of [1, 2, 3]) {
      const markup = row(count)
      expect(markup).toMatch(/^<section aria-labelledby="similar-heading"/)
      expect(markup).toContain(
        '<h2 id="similar-heading" class="text-h2 text-kajal">Similar pieces</h2>'
      )
      expect(markup.match(/<h3/g)).toHaveLength(count)
    }
  })

  it("is two across, three from 640 px, four from 768 px and five from 1,024 px, and hides only a fifth card with no place (ADR 0181)", () => {
    const five = row(5)
    const cells = five.match(/<li class="[^"]*"/g) ?? []
    expect(cells).toHaveLength(5)
    expect(cells.slice(0, 4).join(" ")).not.toContain("hidden")
    expect(cells[4]).toMatch(/max-sm:hidden md:max-lg:hidden"$/)
    expect(five).toMatch(
      /<ul role="list" class="grid grid-cols-2 [^"]*sm:grid-cols-3 [^"]*md:grid-cols-4 lg:grid-cols-5/
    )
    expect(five).toContain(
      'sizes="(min-width: 90rem) 243px, (min-width: 64rem) calc(20vw - 35px), (min-width: 48rem) 22vw, (min-width: 40rem) 30vw, 44vw"'
    )
  })

  it("keeps each card's craft and district, since the row mixes crafts", () => {
    expect(row(3).match(/>Kantha, Birbhum<\/span>/g)).toHaveLength(3)
  })

  it("lets every photograph wait until it nears the screen, with no priority of its own", () => {
    const five = row(5)
    expect(five.match(/<img[^>]*loading="lazy"/g)).toHaveLength(5)
    expect(five).not.toMatch(/fetchpriority/i)
  })
})
