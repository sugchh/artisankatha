import type { SearchParams } from "@artisankatha/shared"
import { headers } from "next/headers"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { cardPiece, type Listing } from "@/lib/catalogue"
import { batch, card, craftValue, listing, typeValue } from "@/lib/catalogue.fixtures"
import { readCatalog } from "@/lib/data/pieces"

import SearchPage from "./page"

// The old store's search-page.test.tsx and the search cases of its listing-page.test.tsx, over the
// store's own page: the reads stubbed, and each state drawn whole. The old craft rail is the Shop
// by type rail here, and the start has it too (Issue 262). The old field's button and its action
// are next/form's; here the action is too, and the field has no button (ADR 0155).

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
vi.mock("next/headers", () => ({ headers: vi.fn() }))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404")
  },
  useRouter: () => ({ push: () => undefined }),
}))
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }))
vi.mock("@/lib/data/pieces", () => ({ readCatalog: vi.fn() }))

const read = vi.mocked(readCatalog)
const request = vi.mocked(headers)

const pieces = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    cardPiece(card({ handle: `piece-${index + 1}`, title: `Piece ${index + 1}` }), "2026-10-05")
  )

const KANTHA = craftValue("kantha", 18)
const DOKRA = craftValue("dokra", 6)

/** The whole stall: 24 pieces of two crafts and two item types. */
const STALL = listing(pieces(24), {
  total: 24,
  facets: {
    craft: [KANTHA, DOKRA],
    type: [typeValue("Saree", 17), typeValue("Diary", 7)],
    price: [],
  },
})

/** What a search finds, whatever its filters; the whole stall for every read with no term. */
const finds = (found: Partial<Listing>, filtered: Partial<Listing> = found) =>
  read.mockImplementation(async (query = {}) => {
    if (query.q === undefined) return STALL
    const filters = [query.craft, query.type, query.price].some((values) => values?.length)
    return listing([], filters ? filtered : found)
  })

const search = async (params: SearchParams) =>
  renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve(params) }))

/** The page's own field. */
const field = (markup: string) => markup.match(/<input[^>]*type="search"[^>]*>/)?.[0] ?? ""

beforeEach(() => {
  read.mockReset()
  finds({})
  request.mockReset()
  request.mockResolvedValue(
    new Headers({
      host: "artisankatha.test",
      referer: "https://artisankatha.test/shop?sort=price_asc",
    })
  )
})

describe("the search's start", () => {
  it("answers no term with the field, focused as the page opens, and the crafts with their counts, from the stall's own read", async () => {
    for (const params of [{}, { q: "   " }, { sort: "price_asc" }]) {
      read.mockClear()
      const markup = await search(params)
      expect(markup).toMatch(/<h1[^>]*>Search the stall<\/h1>/)
      expect(markup).toMatch(/<search aria-label="Search the stall"><form [^>]*action="\/search"/)
      expect(field(markup)).toContain('name="q"')
      expect(field(markup)).toContain('autofocus=""')
      expect(field(markup)).toContain('placeholder="Search 24 pieces"')
      expect(field(markup)).not.toContain("value=")
      expect(markup).toMatch(/<h2[^>]*>Browse by craft<\/h2>/)
      expect(markup).toMatch(
        /<a href="\/crafts\/kantha"[^>]*>Kantha<span[^>]*>18<span class="sr-only"> pieces<\/span><\/span><\/a>.*<a href="\/crafts\/dokra"[^>]*>Dokra<span/
      )
      expect(markup).toContain("Search looks at piece names, crafts, item types and districts.")
      expect(read.mock.calls).toEqual([[]])
    }
  })

  it("covers a phone's screen, with Cancel back to the page the shopper came from", async () => {
    const markup = await search({})
    expect(markup).toMatch(/<div data-search-start="" class="[^"]*max-md:fixed max-md:inset-0/)
    expect(markup).toMatch(/<a href="\/shop\?sort=price_asc" class="[^"]*md:hidden">Cancel<\/a>/)

    request.mockResolvedValue(new Headers({ host: "artisankatha.test" }))
    expect(await search({})).toMatch(/<a href="\/" class="[^"]*">Cancel<\/a>/)
  })

  // The store's own: the owner's drawing and Issue 262.
  it("has Shop by type over its name from 768 px, and after the crafts on a phone", async () => {
    const markup = await search({})
    const rails = [...markup.matchAll(/<nav aria-label="Shop by type" class="([^"]*)"/g)]
    expect(rails.map(([, classes]) => /max-md:hidden|md:hidden/.exec(classes ?? "")?.[0])).toEqual([
      "max-md:hidden",
      "md:hidden",
    ])
    expect(rails[0]?.index).toBeLessThan(markup.indexOf("<h1"))
    expect(rails[1]?.index).toBeGreaterThan(markup.indexOf("Search looks at"))
  })
})

describe("a search's results", () => {
  it("scopes the listing to the term, trimmed, under Shop by type, in place of the start", async () => {
    finds({ cards: pieces(1), total: 1, page_count: 1 })
    const markup = await search({ q: " Dhokra " })
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ q: "Dhokra" }))
    expect(markup.match(/<nav aria-label="Shop by type"/g)).toHaveLength(1)
    expect(markup).not.toContain('aria-current="page"')
    expect(markup).toMatch(/<h1[^>]*>1 piece for <span[^>]*>Dhokra<\/span><\/h1>/)
    expect(field(markup)).toContain('value="Dhokra"')
    // A shopper with results reads them, so the field takes no focus.
    expect(field(markup)).not.toContain("autofocus")
    expect(markup).not.toContain("data-search-start")
    expect(markup).not.toContain("Cancel")
  })

  it("reads the term with what else is applied, then the search with no filter, and the stall", async () => {
    finds({ cards: pieces(3), total: 3, page_count: 1 })
    await search({ q: "kantha", craft: "dokra", sort: "price_asc" })
    expect(read.mock.calls).toEqual([
      [
        {
          q: "kantha",
          craft: ["dokra"],
          type: [],
          price: [],
          batch: null,
          sort: "price_asc",
          page: 1,
        },
      ],
      [],
      [{ q: "kantha" }],
    ])
  })

  it("heads the results with the count and the term, and keeps the term through the form and every link", async () => {
    finds({
      cards: pieces(24),
      total: 30,
      page_count: 2,
      facets: { craft: [KANTHA, DOKRA], type: [], price: [] },
    })
    const markup = await search({ q: "kantha", craft: "kantha" })
    expect(markup).toMatch(/<h1[^>]*>30 pieces for <span[^>]*>kantha<\/span><\/h1>/)
    // The field counts the stall's pieces, from the stall's own answer.
    expect(field(markup)).toContain('placeholder="Search 24 pieces"')
    const form = markup.slice(markup.indexOf("<h1")).match(/<form.*<\/form>/)?.[0] ?? ""
    expect(form).toContain('<input type="hidden" name="q" value="kantha"/>')
    expect(form).toMatch(/href="\/search\?q=kantha"[^>]*aria-label="Remove filter: Kantha"/)
    expect(form).toContain('href="/search?q=kantha&amp;craft=kantha&amp;page=2"')
    // The h1 shows the count, so the toolbar's status is a screen reader's alone.
    expect(form).toMatch(
      /<div role="status" class="sr-only">30 pieces<span class="sr-only">, newest first<\/span><\/div>/
    )
    // Under a filter the craft facet is not the pieces shown, so no line names their crafts.
    expect(form).not.toContain("From Kantha")
    expect(form.match(/<h2/g)).toHaveLength(24)
    // A search mixes crafts, so every card keeps its craft and district.
    expect(form.match(/>Kantha, Birbhum</g)).toHaveLength(24)
    // Not the last page, so no end panel.
    expect(form).not.toContain("That&#x27;s every")
    expect(markup).not.toContain("Free delivery")
  })

  it("names the crafts of the pieces found, and closes the last page with the way to every craft", async () => {
    finds({
      cards: pieces(7),
      total: 7,
      page_count: 1,
      facets: { craft: [craftValue("sabai", 7)], type: [], price: [] },
    })
    const markup = await search({ q: "basket" })
    expect(markup).toMatch(/<h1[^>]*>7 pieces for <span[^>]*>basket<\/span><\/h1>/)
    // The line stands where a listing's count does, before Sort.
    expect(markup).toMatch(/role="status".*>All from Sabai\.<\/p>.*Sort/)
    expect(markup).toContain("That&#x27;s every piece for &quot;basket&quot;")
    expect(markup).toMatch(/href="\/crafts"[^>]*>See all crafts</)
  })

  it("says how many found pieces the filters leave out on the last page, with the way to all of them", async () => {
    finds(
      { cards: pieces(12), total: 12, page_count: 1 },
      { cards: pieces(3), total: 3, page_count: 1 }
    )
    const markup = await search({ q: "kantha", type: "stole" })
    expect(markup).toContain("9 more pieces for &quot;kantha&quot; wait outside your filters.")
    expect(markup).toMatch(
      /href="\/search\?q=kantha"[^>]*>See all 12 pieces for &quot;kantha&quot;</
    )
  })

  // The store's own: the answer still counts the crafts beside a craft that it doesn't list.
  it("names no crafts over a filter that leaves nothing, whatever the address names", async () => {
    const facets = { craft: [KANTHA], type: [], price: [] }
    finds({ cards: pieces(6), total: 6, page_count: 1, facets }, { total: 0, facets })
    const markup = await search({ q: "kantha", craft: "dokra" })
    expect(markup).toContain("No pieces match these filters")
    expect(markup).not.toMatch(/From Kantha|All from/)
  })

  it("keeps its head and the listing's own empty state when a filter empties the results, over its newest pieces", async () => {
    finds({ cards: pieces(6), total: 6, page_count: 1 }, { total: 0, page_count: 0 })
    const markup = await search({ q: "kantha", type: "basket" })
    expect(markup).toMatch(/<h1[^>]*>0 pieces for <span[^>]*>kantha<\/span><\/h1>/)
    expect(markup).toContain("No pieces match these filters")
    expect(markup).toMatch(/href="\/search\?q=kantha"[^>]*>Clear all filters</)
    expect(markup).toMatch(/<h2[^>]*>Newest pieces<\/h2>/)
    expect(markup.match(/<article\b/g)).toHaveLength(4)
  })

  it("leaves the arrival badge off a batch's cards, and is not found past its last page", async () => {
    read.mockImplementation(async (query = {}) =>
      query.q === undefined
        ? STALL
        : listing([{ ...pieces(1)[0]!, badge: { kind: "arrived", label: "Arrived 11 Dec" } }], {
            batches: [batch()],
          })
    )
    const markup = await search({ q: "kantha", batch: "arrived-kantha" })
    expect(markup).not.toContain('data-slot="badge"')
    expect(markup).toContain('<input type="hidden" name="batch" value="arrived-kantha"/>')

    finds({ total: 30, page: 3, page_count: 2 })
    await expect(search({ q: "kantha", page: "3" })).rejects.toThrow("404")
  })
})

describe("a search with no match", () => {
  it("is a page of its own: the aside, the term, the suggestion, what a search covers, the help and the crafts to browse", async () => {
    finds({ did_you_mean: "Kantha" })
    const markup = await search({ q: "kanta" })
    expect(field(markup)).toContain('value="kanta"')
    expect(markup).toMatch(/<p lang="hi-Latn"[^>]*>Kuch nahi mila<\/p>/)
    expect(markup).toMatch(/<h1[^>]*>Nothing in the stall matches <span[^>]*>kanta<\/span><\/h1>/)
    expect(markup).toMatch(/Did you mean <a href="\/search\?q=Kantha"[^>]*>Kantha<\/a>\?/)
    expect(markup).toContain(
      "Search looks at piece names, crafts, item types and districts. Try one word, like Kantha or Dokra."
    )
    expect(markup).toMatch(/<a href="https:\/\/wa\.me\/917477793196"[^>]*>Tell us on WhatsApp<\/a>/)
    expect(markup).toMatch(/<h2[^>]*>Browse by craft<\/h2>/)
    // Tiles from 768 px, in English alone, and pills on a phone.
    expect(markup).toMatch(/<ul class="[^"]*\bhidden md:grid\b[^"]*">.*>Kantha<\/a><\/h3>/)
    expect(markup).not.toContain('lang="bn"')
    expect(markup).toMatch(/<ul class="[^"]*\bmd:hidden">.*href="\/crafts\/kantha"/)
    expect(markup).not.toContain('role="status"')
    expect(markup).not.toContain("Sort by")
  })

  it("offers no suggestion when the catalogue has none, and no craft when the stall sells none", async () => {
    read.mockResolvedValue(listing())
    const markup = await search({ q: "ajrak" })
    expect(markup).toMatch(/Nothing in the stall matches <span[^>]*>ajrak<\/span>/)
    expect(markup).not.toContain("Did you mean")
    expect(markup).toContain("Search looks at piece names, crafts, item types and districts.</p>")
    expect(markup).not.toContain("Browse by craft")
  })

  // The store's own: the old one said "No pieces match these filters" of a word no piece holds.
  it("is the answer under a filter too, when no piece holds the term at all", async () => {
    finds({})
    const markup = await search({ q: "ajrak", type: "saree" })
    expect(markup).toContain("Nothing in the stall matches")
    expect(markup).not.toContain("No pieces match these filters")
  })
})
