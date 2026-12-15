import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { listing, typeValue } from "@/lib/catalogue.fixtures"
import { readCategory } from "@/lib/data/category"
import { readCatalog, readItemTypes } from "@/lib/data/pieces"
import type { Piece } from "@/lib/piece"

import CategoryPage, { generateMetadata } from "./page"

// A kind of piece's page as the server draws it, with the category's and the catalogue's reads
// stubbed. The old store's listing tests come with round 3's catalogue answer (ADR 0052), so this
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
  // The facet panel's island asks for the router as it draws (ADR 0066).
  useRouter: () => ({ push: () => undefined }),
}))
// The trail's structured data names the site's address (ADR 0104).
vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.test" } }) }))
vi.mock("@/lib/data/pieces", () => ({
  readCatalog: vi.fn(),
  readItemTypes: vi.fn(async () => []),
}))
vi.mock("@/lib/data/category", () => ({ readCategory: vi.fn() }))

const read = vi.mocked(readCatalog)
const category = vi.mocked(readCategory)

const TEXTILES = { name: "Textiles", handle: "textiles", description: null }

const piece = (n: number): Piece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  craftLine: "Kantha, Birbhum",
  price: toPaise(1250),
  photo: `http://localhost:9000/static/piece-${n}.webp`,
  badge: null,
  left: null,
})

/** A page of the catalogue as readCatalog answers it: these cards, of `total` pieces. */
const answer = (cards: Piece[], total: number, page = 1) => listing(cards, { total, page })

const props = (handle: string, search: Record<string, string> = {}) => ({
  params: Promise.resolve({ category: handle }),
  searchParams: Promise.resolve(search),
})

const open = async (handle: string, search?: Record<string, string>) =>
  renderToStaticMarkup(await CategoryPage(props(handle, search)))

beforeEach(() => {
  read.mockReset()
  category.mockReset()
  category.mockImplementation(async (handle) => (handle === "textiles" ? TEXTILES : null))
})

describe("a kind of piece's page", () => {
  it("is headed by the category's name, and counts and lists only its pieces", async () => {
    read.mockResolvedValue(answer([piece(1), piece(2)], 2))
    const markup = await open("textiles")

    expect(markup).toMatch(/<h1[^>]*>Textiles<\/h1>/)
    expect(markup).toMatch(
      /<div role="status"[^>]*>2 pieces<span class="sr-only">, newest first<\/span><\/div>/
    )
    expect(markup.match(/<article\b/g)).toHaveLength(2)
    expect(read.mock.calls).toEqual([
      [
        {
          category: "textiles",
          craft: [],
          type: [],
          price: [],
          batch: null,
          sort: "newest",
          page: 1,
        },
      ],
      // The end panel leads on to the rest of the stall, and counts it.
      [],
    ])
  })

  it("is headed by the Shop by type rail, of the whole stall's types, with no tile marked", async () => {
    vi.mocked(readItemTypes).mockResolvedValueOnce(
      ["Saree", "Basket"].map((label) => typeValue(label, 3))
    )
    read.mockResolvedValue(answer([piece(1)], 1))
    const markup = await open("textiles", { type: "saree" })
    const rail = markup.match(/<nav aria-label="Shop by type".*?<\/nav>/)?.[0] ?? ""

    // Each tile leads to the whole shop's listing of its type, so no tile is this page.
    expect([...rail.matchAll(/<a href="([^"]*)"/g)].map(([, href]) => href)).toEqual([
      "/shop?type=saree",
      "/shop?type=basket",
    ])
    expect(rail).not.toContain("aria-current")
  })

  it("reads its sort order from the address, beside the category", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    await open("textiles", { sort: "price_desc" })

    expect(read.mock.calls).toEqual([
      [
        {
          category: "textiles",
          craft: [],
          type: [],
          price: [],
          batch: null,
          sort: "price_desc",
          page: 1,
        },
      ],
      // The end panel leads on to the rest of the stall, and counts it.
      [],
    ])
  })

  it("reads the whole category once more while filters apply, for the filter sheet's line", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    await open("textiles", { type: "saree", sort: "price_asc" })

    expect(read.mock.calls).toEqual([
      [
        {
          category: "textiles",
          craft: [],
          type: ["saree"],
          price: [],
          batch: null,
          sort: "price_asc",
          page: 1,
        },
      ],
      [],
      // The line names every piece the category holds: "Textiles, 18 pieces".
      [{ category: "textiles" }],
    ])
  })

  it("opens with its trail: Home and All pieces as links, then the category as the page shown", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    const markup = await open("textiles")
    const trail = markup.match(/<nav aria-label="Breadcrumb".*?<\/nav>/)?.[0] ?? ""

    expect(trail).toMatch(/<a[^>]*href="\/"[^>]*>Home<\/a>/)
    expect(trail).toMatch(/<a[^>]*href="\/shop"[^>]*>All pieces<\/a>/)
    expect(trail).toMatch(/<li[^>]*aria-current="page"[^>]*>Textiles<\/li>/)
    // A phone's one link leads to the nearest parent, the shop.
    expect(trail).toMatch(
      /<a[^>]*href="\/shop"[^>]*data-slot="breadcrumb-back".*<span class="sr-only">Back to <\/span>All pieces/
    )
  })

  it("shows the operator's sentence about the category under its name, and nothing without one", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    expect(await open("textiles")).toMatch(/<h1[^>]*>Textiles<\/h1><\/div>/)

    category.mockResolvedValue({ ...TEXTILES, description: "Stoles, sarees and quilts." })
    expect(await open("textiles")).toMatch(
      /<h1[^>]*>Textiles<\/h1><p[^>]*>Stoles, sarees and quilts\.<\/p><\/div>/
    )
  })

  it("is not found for a handle Medusa has no category for, and reads no pieces for it", async () => {
    await expect(open("sarees-of-the-week")).rejects.toThrow("404")

    expect(read).not.toHaveBeenCalled()
  })

  it("is a page with no count and one way on, to the shop, while the category has no pieces", async () => {
    read.mockResolvedValue(answer([], 0))
    const markup = await open("textiles")

    expect(markup).toMatch(/<h1[^>]*>Textiles<\/h1>/)
    expect(markup).toMatch(/<h2[^>]*>No pieces here right now<\/h2>/)
    expect(markup).toMatch(/href="\/shop"[^>]*>See all pieces</)
    expect(markup).not.toMatch(/\d+ pieces?</)
  })

  // The old listing page's two cases of a category, with their words.
  it("closes its last page with the rest of the stall, and no end panel before it", async () => {
    read.mockImplementation(async (query = {}) =>
      query.category ? answer([piece(1)], 5) : answer([piece(1)], 73)
    )
    const markup = await open("textiles")
    expect(markup).toContain("That&#x27;s every piece in Textiles")
    expect(markup).toContain("68 more pieces wait in the rest of the stall.")
    expect(markup).toMatch(/<a href="\/shop"[^>]*>See all 73 pieces<\/a>/)

    read.mockResolvedValue(answer([piece(1)], 30))
    expect(await open("textiles")).not.toContain("That&#x27;s every")
  })

  it("names the one item type it filters by in the end panel's title, and counts the category's pieces", async () => {
    const facets = { craft: [], type: [typeValue("Diary", 9, { plural: "diaries" })], price: [] }
    read.mockImplementation(async (query = {}) =>
      query.type ? { ...answer([piece(1)], 9), facets } : answer([piece(1)], 60)
    )
    const markup = await open("textiles", { type: "diary" })
    expect(markup).toContain("That&#x27;s every diary that matches")
    expect(markup).toContain("51 more pieces in Textiles wait outside your filters.")
    expect(markup).toMatch(/<a href="\/shop\/textiles"[^>]*>See all 60 pieces in Textiles<\/a>/)
  })

  it("keeps the category in each page's link, and is not found past its last page", async () => {
    read.mockResolvedValue(answer([piece(25)], 36, 2))
    const markup = await open("textiles", { page: "2" })

    expect(read.mock.calls).toEqual([
      [
        {
          category: "textiles",
          craft: [],
          type: [],
          price: [],
          batch: null,
          sort: "newest",
          page: 2,
        },
      ],
      // The end panel leads on to the rest of the stall, and counts it.
      [],
    ])
    expect(markup).toContain("Page 2 of 2")
    expect(markup).toMatch(/<a href="\/shop\/textiles"[^>]*data-slot="pagination-previous"/)
    // The form asks for the category's own path, so a sort stays in the category.
    expect(markup).toMatch(/<form[^>]* action="\/shop\/textiles"/)

    read.mockResolvedValue(answer([], 36, 3))
    await expect(open("textiles", { page: "3" })).rejects.toThrow("404")
  })
})

describe("a kind of piece's metadata", () => {
  it("titles the page with the category's name and points at its own address", async () => {
    expect(await generateMetadata(props("textiles"))).toMatchObject({
      title: "Textiles",
      description: "Textiles from the stall, the newest first, each with its photograph and price.",
      alternates: { canonical: "/shop/textiles" },
      robots: { index: true, follow: true },
    })
    expect(await generateMetadata(props("textiles", { page: "2" }))).toMatchObject({
      title: "Textiles, page 2",
      alternates: { canonical: "/shop/textiles?page=2" },
    })
  })

  it("describes the category in the operator's words when there are some", async () => {
    category.mockResolvedValue({ ...TEXTILES, description: "Stoles, sarees and quilts." })

    expect(await generateMetadata(props("textiles"))).toMatchObject({
      description: "Stoles, sarees and quilts.",
    })
  })

  it("is titled as not found for a handle Medusa has no category for", async () => {
    expect(await generateMetadata(props("sarees-of-the-week"))).toEqual({ title: "Page not found" })
  })
})
