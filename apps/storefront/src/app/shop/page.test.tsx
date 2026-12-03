import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readCatalog } from "@/lib/data/pieces"
import type { Piece } from "@/lib/piece"

import ShopPage from "./page"

// The shop as the server draws it, with the catalogue's read stubbed. The old store's listing
// tests are built on round 3's catalogue answer, so they come then (ADR 0052). Until then this
// file is the store's own, and its empty case keeps the old one's words.

// A test has no Next.js router, so a plain link stands in for next/link, with an address written
// out as Next.js writes one. getImageProps reads the build's image settings, which a test doesn't
// have, so a stand-in hands back what it was asked for.
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: string | UrlObject }) => (
    <a href={typeof href === "string" ? href : `${href.pathname}${href.search ?? ""}`} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404")
  },
}))
vi.mock("@/lib/data/pieces", () => ({ readCatalog: vi.fn() }))

const read = vi.mocked(readCatalog)

const piece = (n: number): Piece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  price: toPaise(1250),
  photo: `http://localhost:9000/static/piece-${n}.webp`,
})

/** A page of the catalogue as readCatalog answers it: these cards, of `total` pieces. */
const answer = (cards: Piece[], total: number, page = 1) => ({
  cards,
  total,
  page,
  page_size: 24,
  page_count: Math.ceil(total / 24),

  facets: { type: [], price: [] },
})

const shop = async (params: Record<string, string | string[]> = {}) =>
  renderToStaticMarkup(await ShopPage({ searchParams: Promise.resolve(params) }))

beforeEach(() => {
  read.mockReset()
})

describe("the shop", () => {
  it("counts the pieces and lists each one as a card, its name an h2 under the page's h1", async () => {
    read.mockResolvedValue(answer([piece(1), piece(2), piece(3)], 3))
    const markup = await shop()

    expect(markup).toMatch(/<h1[^>]*>All pieces<\/h1>/)
    expect(markup).toMatch(
      /<p role="status"[^>]*>3 pieces<span class="sr-only">, newest first<\/span><\/p>/
    )
    expect(markup.match(/<article\b/g)).toHaveLength(3)
    expect(markup).toMatch(/<h2[^>]*><a href="\/products\/piece-1"[^>]*>Piece 1<\/a><\/h2>/)
    // One page needs no pagination.
    expect(markup).not.toContain('aria-label="Pagination"')
  })

  it("opens with its trail: Home as a link, then the shop itself as the page shown", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    const markup = await shop()
    const trail = markup.match(/<nav aria-label="Breadcrumb".*?<\/nav>/)?.[0] ?? ""

    expect(trail).toMatch(/<a[^>]*href="\/"[^>]*>Home<\/a>/)
    expect(trail).toMatch(/<li[^>]*aria-current="page"[^>]*>All pieces<\/li>/)
    // A phone shows the parent alone, and a screen reader hears where it leads.
    expect(trail).toMatch(/<span class="sr-only">Back to <\/span>Home/)
    expect(markup.indexOf("</nav>")).toBeLessThan(markup.indexOf("<h1"))
  })

  it("says the stall is empty in one sentence and leads home, with no count and no list", async () => {
    read.mockResolvedValue(answer([], 0))
    const markup = await shop()

    expect(markup).toMatch(/<h2[^>]*>No pieces here right now<\/h2>/)
    expect(markup).toContain("The pieces here have found homes, or the next batch hasn")
    expect(markup).toMatch(/href="\/"[^>]*>Back to home</)
    expect(markup).not.toMatch(/\d+ pieces?</)
    expect(markup).not.toContain("<ul")
    // No form and no Sort over nothing.
    expect(markup).not.toContain("<form")
    expect(markup).not.toContain("Sort by")
  })

  it("is one GET form to its own path, which holds the count, Sort and every card", async () => {
    read.mockResolvedValue(answer([piece(1), piece(2), piece(3)], 3))
    const markup = await shop({ sort: "price_desc" })
    const form = markup.match(/<form.*<\/form>/)?.[0] ?? ""

    expect(form).toMatch(/^<form[^>]* action="\/shop"/)
    // No method on a form means GET: the browser writes the fields into the address.
    expect(form).not.toMatch(/^<form[^>]* method=/)
    // The count's status names the sort order for a screen reader, which reads it out when a
    // sort changes it (ADR 0058).
    expect(form).toMatch(
      /<p role="status"[^>]*>3 pieces<span class="sr-only">, sorted by price, high to low<\/span><\/p>/
    )
    expect(form).toMatch(/<input type="radio"[^>]* name="sort" checked="" value="price_desc"/)
    expect(form).toMatch(/<button type="submit"[^>]*>Sort<\/button>/)
    expect(form.match(/<article\b/g)).toHaveLength(3)
    // The page's number is no field of the form, so a new sort order starts on the first page.
    expect(form).not.toMatch(/<input[^>]* name="page"/)
  })

  it("keeps the sort order in each page's link, and leaves the newest first out of the address", async () => {
    read.mockResolvedValue(answer([piece(25), piece(26)], 73, 2))
    const sorted = await shop({ sort: "price_asc", page: "2" })

    expect(sorted).toMatch(/<a href="\/shop\?sort=price_asc"[^>]*data-slot="pagination-previous"/)
    expect(sorted).toMatch(/<a href="\/shop\?sort=price_asc&amp;page=3"[^>]*aria-label="Page 3"/)

    const newest = await shop({ sort: "newest", page: "2" })
    expect(newest).toMatch(/<a href="\/shop\?page=3"[^>]*aria-label="Page 3"/)
  })

  it("reads its page from the address, and a page nobody could have meant as the first", async () => {
    read.mockResolvedValue(answer([piece(25)], 73, 2))
    await shop({ page: "2" })
    await shop({ page: "two" })

    expect(read.mock.calls).toEqual([
      [{ type: [], price: [], sort: "newest", page: 2 }],
      [{ type: [], price: [], sort: "newest", page: 1 }],
    ])
  })

  it("reads its sort order from the address, and one the store doesn't offer as the newest first", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    await shop({ sort: "price_asc" })
    await shop({ sort: "cheapest" })

    expect(read.mock.calls).toEqual([
      [{ type: [], price: [], sort: "price_asc", page: 1 }],
      [{ type: [], price: [], sort: "newest", page: 1 }],
    ])
  })

  it("reads the item types and price bands its address asks for, each once", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    await shop({ type: ["diary", "tray", "diary"], price: "under-1000" })

    expect(read.mock.calls).toEqual([
      [{ type: ["diary", "tray"], price: ["under-1000"], sort: "newest", page: 1 }],
    ])
  })

  it("keeps the filters in each page's link, and in the form, so a sort keeps them too", async () => {
    read.mockResolvedValue(answer([piece(25), piece(26)], 32, 2))
    const markup = await shop({ price: "under-1000", type: "diary", sort: "price_asc", page: "2" })
    const form = markup.match(/<form.*<\/form>/)?.[0] ?? ""

    // The address writes the filters in one order, whatever order they came in.
    expect(markup).toMatch(
      /<a href="\/shop\?type=diary&amp;price=under-1000&amp;sort=price_asc"[^>]*data-slot="pagination-previous"/
    )
    expect(form).toContain('<input type="hidden" name="type" value="diary"/>')
    expect(form).toContain('<input type="hidden" name="price" value="under-1000"/>')
  })

  it("counts every piece on each page, and links the pages under the grid, the page shown marked", async () => {
    read.mockResolvedValue(answer([piece(25), piece(26)], 73, 2))
    const markup = await shop({ page: "2" })

    expect(markup).toMatch(
      /<p role="status"[^>]*>73 pieces<span class="sr-only">, newest first<\/span><\/p>/
    )
    expect(markup).toContain('aria-label="Pagination"')
    expect(markup).toContain("Page 2 of 4")
    expect(markup).toMatch(/<span[^>]*aria-current="page"[^>]*>2<\/span>/)
    // The first page is the shop's bare address, and every other page carries its number.
    expect(markup).toMatch(/<a href="\/shop"[^>]*data-slot="pagination-previous"/)
    expect(markup).toMatch(/<a href="\/shop\?page=3"[^>]*aria-label="Page 3"/)
    expect(markup).toMatch(/<a href="\/shop\?page=3"[^>]*data-slot="pagination-next"/)
  })

  it("is not found past its last page", async () => {
    read.mockResolvedValue(answer([], 73, 5))

    await expect(shop({ page: "5" })).rejects.toThrow("404")
  })
})
