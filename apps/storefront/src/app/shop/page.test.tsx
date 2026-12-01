import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { listPieces } from "@/lib/data/pieces"
import type { Piece } from "@/lib/piece"

import ShopPage from "./page"

// The shop as the server draws it, with the read of the pieces stubbed. The old store's listing
// tests are built on round 3's catalogue answer, so they come then (ADR 0052). Until then this
// file is the store's own, and its empty case keeps the old one's words.

// A test has no Next.js router, so a plain link stands in for next/link. Next.js's image loads
// the root's React 18 under Node, so a plain image stands in for it.
vi.mock("next/link", () => ({
  default: ({ href, className, children }: ComponentProps<"a">) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element -- a test double for next/image
  default: ({ src, alt }: ComponentProps<"img">) => <img src={src} alt={alt} />,
}))
vi.mock("@/lib/data/pieces", () => ({ listPieces: vi.fn() }))

const read = vi.mocked(listPieces)

const piece = (n: number): Piece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  price: toPaise(1250),
  photo: `http://localhost:9000/static/piece-${n}.webp`,
})

const shop = async () => renderToStaticMarkup(await ShopPage())

beforeEach(() => {
  read.mockReset()
})

describe("the shop", () => {
  it("counts the pieces and lists each one as a card, its name an h2 under the page's h1", async () => {
    read.mockResolvedValue([piece(1), piece(2), piece(3)])
    const markup = await shop()

    expect(markup).toMatch(/<h1[^>]*>All pieces<\/h1>/)
    expect(markup).toContain("3 pieces")
    expect(markup.match(/<li\b/g)).toHaveLength(3)
    expect(markup).toMatch(/<h2[^>]*><a href="\/products\/piece-1"[^>]*>Piece 1<\/a><\/h2>/)
  })

  it("says the stall is empty in one sentence and leads home, with no count and no list", async () => {
    read.mockResolvedValue([])
    const markup = await shop()

    expect(markup).toMatch(/<h2[^>]*>No pieces here right now<\/h2>/)
    expect(markup).toContain("The pieces here have found homes, or the next batch hasn")
    expect(markup).toMatch(/href="\/"[^>]*>Back to home</)
    expect(markup).not.toMatch(/\d+ pieces?</)
    expect(markup).not.toContain("<ul")
  })
})
