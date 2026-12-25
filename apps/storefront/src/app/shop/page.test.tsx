import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CatalogFacets } from "@/lib/catalogue"
import { craftValue, listing, typeValue } from "@/lib/catalogue.fixtures"
import { readCatalog, readItemTypes } from "@/lib/data/pieces"
import type { Piece } from "@/lib/piece"

import ShopPage from "./page"

// The shop as the server draws it, with the catalogue's read stubbed. The old store's
// listing-page.test.tsx is here case by case, over the store's own page: its category's, craft's
// and search's cases are in those pages' tests (ADR 0123).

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
vi.mock("@/lib/data/pieces", () => ({ readCatalog: vi.fn(), readItemTypes: vi.fn() }))

const read = vi.mocked(readCatalog)
const itemTypes = vi.mocked(readItemTypes)

const piece = (n: number): Piece => ({
  handle: `piece-${n}`,
  title: `Piece ${n}`,
  craftLine: "Kantha, Birbhum",
  price: toPaise(1250),
  photo: `http://localhost:9000/static/piece-${n}.webp`,
  badge: null,
  left: null,
})

/** The price facet as the stall answers it: the four bands, each with its count. */
const bands = (under: number, low: number, mid: number, high: number) => [
  { key: "under-1000", label: "Under ₹1,000", count: under },
  { key: "1000-2999", label: "₹1,000 to ₹2,999", count: low },
  { key: "3000-9999", label: "₹3,000 to ₹9,999", count: mid },
  { key: "10000-and-over", label: "₹10,000 and over", count: high },
]

const NO_FACETS: CatalogFacets = { craft: [], type: [], price: [] }

/** A page of the catalogue as readCatalog answers it: these cards, of `total` pieces. */
const answer = (cards: Piece[], total: number, page = 1, facets: CatalogFacets = NO_FACETS) =>
  listing(cards, { total, page, facets })

/** Twelve cards, the fewest a listing shows its filters for. */
const twelve = Array.from({ length: 12 }, (_, index) => piece(index + 1))

/** The classes of the grid of cards: the one list that says it is one, as its rows are subgrids. */
const gridOf = (markup: string) =>
  markup.match(/<ul role="list" class="(grid [^"]*)"/)?.[1]?.split(" ") ?? []

const shop = async (params: Record<string, string | string[]> = {}) =>
  renderToStaticMarkup(await ShopPage({ searchParams: Promise.resolve(params) }))

beforeEach(() => {
  read.mockReset()
  itemTypes.mockReset()
  itemTypes.mockResolvedValue([])
})

describe("the shop", () => {
  it("counts the pieces and lists each one as a card, its name an h2 under the page's h1", async () => {
    read.mockResolvedValue(answer([piece(1), piece(2), piece(3)], 3))
    const markup = await shop()

    expect(markup).toMatch(/<h1[^>]*>All pieces<\/h1>/)
    expect(markup).toMatch(
      /<div role="status"[^>]*>3 pieces<span class="sr-only">, newest first<\/span><\/div>/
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
      /<div role="status"[^>]*>3 pieces<span class="sr-only">, sorted by price, high to low<\/span><\/div>/
    )
    expect(form).toMatch(/<input type="radio"[^>]* name="sort" checked="" value="price_desc"/)
    expect(form).toMatch(/<button type="submit"[^>]*>Sort<\/button>/)
    expect(form.match(/<article\b/g)).toHaveLength(3)
    // The page's number is no field of the form, so a new sort order starts on the first page.
    expect(form).not.toMatch(/<input[^>]* name="page"/)
  })

  it("names the one item type it filters by in its count, and counts pieces under two", async () => {
    const facets = {
      craft: [],
      type: [
        typeValue("Diary", 9, { plural: "diaries" }),
        typeValue("Tray", 7, { plural: "trays" }),
      ],
      price: bands(32, 0, 0, 0),
    }
    read.mockResolvedValue(answer([piece(1)], 9, 1, facets))
    expect(await shop({ type: "diary" })).toMatch(
      /<div role="status"[^>]*>9 diaries<span class="sr-only">, newest first<\/span><\/div>/
    )
    expect(await shop({ type: ["diary", "tray"] })).toMatch(/<div role="status"[^>]*>9 pieces</)
    // A type the answer doesn't list is no filter, so it changes no word of the count.
    expect(await shop({ type: ["diary", "basket"] })).toMatch(/<div role="status"[^>]*>9 diaries</)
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
      [{ craft: [], type: [], price: [], batch: null, sort: "newest", page: 2 }],
      [{ craft: [], type: [], price: [], batch: null, sort: "newest", page: 1 }],
    ])
  })

  it("reads its sort order from the address, and one the store doesn't offer as the newest first", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    await shop({ sort: "price_asc" })
    await shop({ sort: "cheapest" })

    expect(read.mock.calls).toEqual([
      [{ craft: [], type: [], price: [], batch: null, sort: "price_asc", page: 1 }],
      [{ craft: [], type: [], price: [], batch: null, sort: "newest", page: 1 }],
    ])
  })

  it("reads the item types and price bands its address asks for, each once, then the whole stall", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    await shop({ type: ["diary", "tray", "diary"], price: "under-1000" })

    expect(read.mock.calls).toEqual([
      [
        {
          craft: [],
          type: ["diary", "tray"],
          price: ["under-1000"],
          batch: null,
          sort: "newest",
          page: 1,
        },
      ],
      // While filters apply, the filter sheet's line counts every piece: "73 pieces".
      [],
    ])
  })

  it("keeps the filters in each page's link, and ticks their boxes in the form, so a sort keeps them too", async () => {
    const facets = {
      craft: [],
      type: [typeValue("Diary", 9), typeValue("Tray", 7)],
      price: bands(32, 0, 0, 0),
    }
    read.mockResolvedValue(answer([piece(25), piece(26)], 32, 2, facets))
    const markup = await shop({ price: "under-1000", type: "diary", sort: "price_asc", page: "2" })
    const form = markup.match(/<form.*<\/form>/)?.[0] ?? ""

    // The address writes the filters in one order, whatever order they came in.
    expect(markup).toMatch(
      /<a href="\/shop\?type=diary&amp;price=under-1000&amp;sort=price_asc"[^>]*data-slot="pagination-previous"/
    )
    expect(form).toMatch(/<input type="checkbox"[^>]* name="type" checked="" value="diary"/)
    expect(form).toMatch(/<input type="checkbox"[^>]* name="price" checked="" value="under-1000"/)
    expect(form).toMatch(/<input type="checkbox"[^>]* name="type" value="tray"/)
    // The boxes carry the filters now, so no hidden field repeats them.
    expect(form).not.toContain('type="hidden"')
  })

  it("draws the filters from twelve pieces: the Filters pill, a box for each value with its count, and Show pieces", async () => {
    const facets = {
      craft: [],
      type: [typeValue("Diary", 9), typeValue("Tray", 3)],
      price: bands(10, 2, 0, 0),
    }
    read.mockResolvedValue(answer(twelve, 12, 1, facets))
    const form = (await shop()).match(/<form.*<\/form>/)?.[0] ?? ""

    // Below 1,440 px the pill is a disclosure that shows the panel, with no script.
    expect(form).toMatch(
      /<details data-filters-toggle=""><summary aria-label="Filters" aria-controls="listing-filters"/
    )
    // The panel is the page's search landmark named Filters, and holds the groups.
    const panel = form.match(/<search id="listing-filters" aria-label="Filters".*<\/search>/)?.[0]
    expect(
      panel?.match(/<legend[^>]*>[^<]*/g)?.map((legend) => legend.replace(/<[^>]+>/, ""))
    ).toEqual(["Item type", "Price"])
    // Each box's label is its row: the value's name, then its count, read as pieces.
    expect(panel).toMatch(
      /<label[^>]*>.*?name="type" value="diary".*?<span[^>]*>Diary<\/span> <span[^>]*>9<span class="sr-only"> pieces<\/span><\/span><\/label>/
    )
    // A band with no pieces is drawn, disabled, with its 0.
    expect(panel).toMatch(/<input type="checkbox"[^>]* disabled="" name="price" value="3000-9999"/)
    expect(panel).toMatch(/<button type="submit"[^>]*>Show pieces<\/button><\/search>$/)
    // Five across from 1,024 px, and four beside the panel, where a card is 227 px wide (ADR 0176).
    expect(gridOf(form)).toEqual(
      expect.arrayContaining(["sm:grid-cols-3", "lg:grid-cols-5", "xl:grid-cols-4"])
    )
    expect(form).toContain(
      'sizes="(min-width: 90rem) 227px, (min-width: 64rem) calc(20vw - 35px), (min-width: 40rem) 30vw, 44vw"'
    )
  })

  it("filters by craft in a group between Item type and Price, each craft with its count", async () => {
    const facets = {
      craft: [craftValue("kantha", 9), craftValue("dokra", 0)],
      type: [typeValue("Diary", 9), typeValue("Tray", 3)],
      price: bands(10, 2, 0, 0),
    }
    read.mockResolvedValue(answer(twelve, 30, 1, facets))
    const markup = await shop({ craft: "kantha" })

    expect(read.mock.calls[0]).toEqual([
      { craft: ["kantha"], type: [], price: [], batch: null, sort: "newest", page: 1 },
    ])
    const panel = markup.match(/<search id="listing-filters".*<\/search>/)?.[0] ?? ""
    expect(
      panel.match(/<legend[^>]*>[^<]*/g)?.map((legend) => legend.replace(/<[^>]+>/, ""))
    ).toEqual(["Item type", "Craft", "Price"])
    expect(panel).toMatch(/<input type="checkbox"[^>]* name="craft" checked="" value="kantha"/)
    // A craft with no pieces under the other filters stays, disabled.
    expect(panel).toMatch(/<input type="checkbox"[^>]* disabled="" name="craft" value="dokra"/)
    // Its chip removes it, and the next page's link keeps it.
    expect(markup).toMatch(/<a href="\/shop" aria-label="Remove filter: Kantha"/)
    expect(markup).toMatch(/<a href="\/shop\?craft=kantha&amp;page=2"[^>]*aria-label="Page 2"/)
  })

  it("draws no filters under twelve pieces, and keeps them while a box applies one", async () => {
    const facets = { craft: [], type: [], price: bands(3, 8, 0, 0) }
    read.mockResolvedValue(answer(twelve.slice(0, 11), 11, 1, facets))
    const eleven = await shop()
    expect(eleven).not.toContain("data-filters-toggle")
    expect(eleven).not.toContain("<search")
    // With no panel beside them the cards stay five across at the widest too (ADR 0176).
    expect(gridOf(eleven)).toContain("lg:grid-cols-5")
    expect(gridOf(eleven)).not.toContain("xl:grid-cols-4")
    expect(eleven).toMatch(
      /sizes="\(min-width: 90rem\) 243px, \(min-width: 64rem\) calc\(20vw - 35px\), /
    )

    read.mockResolvedValue(answer(twelve.slice(0, 3), 3, 1, facets))
    const narrowed = await shop({ price: "under-1000" })
    expect(narrowed).toMatch(/<summary aria-label="Filters, 1 applied"/)
    expect(narrowed).toMatch(/<span aria-hidden="true"[^>]*>1<\/span><\/summary>/)
  })

  it("draws no box, no chip and no link with a value the address names that no piece holds (ADR 0062, 0063)", async () => {
    const facets = { craft: [], type: [typeValue("Diary", 9)], price: bands(9, 3, 0, 0) }
    // Thirty pieces: two pages, so the page links are drawn too.
    read.mockResolvedValue(answer(twelve, 30, 1, facets))
    const markup = await shop({ type: ["diary", "call-us-now"] })

    expect(markup).toMatch(/name="type" checked="" value="diary"/)
    expect(markup).toMatch(/<summary aria-label="Filters, 1 applied"/)
    // The chip, Clear all filters and the next page's link keep diary and drop the stray value.
    expect(markup).toMatch(/<a href="\/shop" aria-label="Remove filter: Diary"/)
    expect(markup).toMatch(/<a href="\/shop\?type=diary&amp;page=2"[^>]*aria-label="Page 2"/)
    expect(markup).not.toMatch(/call-us-now/i)
  })

  it("names each applied filter in a chip that removes it, and ends the row with Clear all filters", async () => {
    const facets = {
      craft: [],
      type: [typeValue("Diary", 9), typeValue("Tray", 7)],
      price: bands(32, 0, 0, 0),
    }
    read.mockResolvedValue(answer([piece(25), piece(26)], 32, 2, facets))
    const markup = await shop({ price: "under-1000", type: "diary", sort: "price_asc", page: "2" })
    const chips = markup.match(/<ul aria-label="Applied filters".*?<\/ul>/)?.[0] ?? ""

    // A chip drops its own value and the page, and keeps the sort and the other filter.
    expect(chips).toMatch(
      /<a href="\/shop\?price=under-1000&amp;sort=price_asc" aria-label="Remove filter: Diary"[^>]*>Diary<svg[^>]* aria-hidden="true"/
    )
    expect(chips).toMatch(
      /<a href="\/shop\?type=diary&amp;sort=price_asc" aria-label="Remove filter: Under ₹1,000"[^>]*>Under ₹1,000<svg/
    )
    // Clear all filters keeps the sort too.
    expect(chips).toMatch(
      /<a href="\/shop\?sort=price_asc"[^>]*>Clear all filters<\/a><\/li><\/ul>$/
    )
    // The count, then the chips, then the pills, so a keyboard meets the chips before Filters.
    expect(markup.indexOf('role="status"')).toBeLessThan(markup.indexOf("Applied filters"))
    expect(markup.indexOf("Applied filters")).toBeLessThan(markup.indexOf("data-filters-toggle"))
  })

  it("draws no chips while no filter applies", async () => {
    read.mockResolvedValue(
      answer(twelve, 12, 1, { craft: [], type: [], price: bands(10, 2, 0, 0) })
    )
    const markup = await shop({ sort: "price_asc" })

    expect(markup).not.toContain("Applied filters")
    expect(markup).not.toContain("Clear all filters")
  })

  it("says no piece matches the filters, keeps their chips above, and offers Clear all filters once", async () => {
    // Every diary costs under ₹1,000, so the dearest band leaves nothing.
    const facets = {
      craft: [],
      type: [typeValue("Diary", 0), typeValue("Tray", 0)],
      price: bands(9, 0, 0, 0),
    }
    read.mockResolvedValue(answer([], 0, 1, facets))
    const markup = await shop({ type: "diary", price: "10000-and-over" })
    const form = markup.match(/<form.*<\/form>/)?.[0] ?? ""

    expect(form).toMatch(
      /<div role="status"[^>]*>0 pieces<span class="sr-only">, newest first<\/span><\/div>/
    )
    expect(form).toContain('aria-label="Remove filter: Diary"')
    expect(form).toContain('aria-label="Remove filter: ₹10,000 and over"')
    expect(form).toMatch(/<h2[^>]*>No pieces match these filters<\/h2>/)
    expect(form).toContain("Remove a filter above, or clear them all.")
    // One Clear all filters: the empty state's, so the row of chips leaves its own out.
    expect(form.match(/>Clear all filters</g)).toHaveLength(1)
    expect(form).toMatch(/<a href="\/shop" class="[^"]*border-kajal[^"]*">Clear all filters<\/a>/)
    // The panel stays, so the shopper can untick a box, and no card is drawn.
    expect(form).toContain("<search")
    expect(form).not.toContain("<article")
    expect(markup).not.toContain("No pieces here right now")
  })

  it("says no piece matches a filter no piece holds, with no chip and no word from the address", async () => {
    const facets = { craft: [], type: [typeValue("Diary", 9)], price: bands(9, 3, 0, 0) }
    read.mockResolvedValue(answer([], 0, 1, facets))
    const markup = await shop({ type: "call-us-now" })

    expect(markup).toMatch(/<h2[^>]*>No pieces match these filters<\/h2>/)
    expect(markup).toContain("Clear the filters to see every piece.")
    expect(markup).toMatch(/<a href="\/shop"[^>]*>Clear all filters<\/a>/)
    expect(markup).not.toContain("Applied filters")
    expect(markup).not.toMatch(/call-us-now/i)
  })

  it("counts every piece on each page, and links the pages under the grid, the page shown marked", async () => {
    read.mockResolvedValue(answer([piece(25), piece(26)], 73, 2))
    const markup = await shop({ page: "2" })

    expect(markup).toMatch(
      /<div role="status"[^>]*>73 pieces<span class="sr-only">, newest first<\/span><\/div>/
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

// The old listing page's cases of what follows a listing's last piece, with their words.
describe("the shop's end", () => {
  const whole = { craft: [craftValue("kantha", 18), craftValue("dokra", 6)], type: [], price: [] }

  it("closes its last page with the crafts of the stall, and no page before it", async () => {
    read.mockResolvedValue(answer([piece(1)], 3, 1, whole))
    const markup = await shop()
    expect(markup).toContain("That&#x27;s every piece in the stall")
    expect(markup).toContain("2 crafts: Kantha and Dokra.")
    expect(markup).toMatch(/<a href="\/crafts"[^>]*>See all crafts<\/a>/)

    read.mockResolvedValue(answer([piece(1)], 30, 1, whole))
    expect(await shop()).not.toContain("That&#x27;s every")
  })

  it("says how many pieces wait outside the filters, and leads to all of them with the sort kept", async () => {
    read.mockImplementation(async (query) =>
      query ? answer([piece(1)], 9) : answer([piece(1)], 73)
    )
    const markup = await shop({ type: "diary", sort: "price_asc" })
    expect(markup).toContain("That&#x27;s every piece that matches")
    expect(markup).toContain("64 more pieces wait outside your filters.")
    expect(markup).toMatch(/<a href="\/shop\?sort=price_asc"[^>]*>See all 73 pieces<\/a>/)
  })

  it("shows the five newest pieces under a result its filters empty, one heading level down", async () => {
    const facets = { craft: [], type: [typeValue("Diary", 0)], price: [] }
    read.mockImplementation(async (query) =>
      query ? answer([], 0, 1, facets) : answer(twelve, 73)
    )
    const markup = await shop({ type: "diary" })
    const newest = markup.slice(markup.indexOf("Newest pieces"))
    expect(markup).toMatch(/<h2 id="newest-heading"[^>]*>Newest pieces<\/h2>/)
    expect(newest.match(/<article\b/g)).toHaveLength(5)
    expect(newest.match(/<h3\b/g)).toHaveLength(5)
    // One row of five from 1,024 px, and one of four beside the panel, where the fifth has no place
    // (ADR 0181).
    expect(gridOf(newest)).toEqual(
      expect.arrayContaining(["md:grid-cols-4", "lg:grid-cols-5", "xl:grid-cols-4"])
    )
    const cells = newest.match(/<li class="[^"]*"/g) ?? []
    expect(cells.slice(0, 4).join(" ")).not.toContain("hidden")
    expect(cells[4]).toMatch(/max-sm:hidden md:max-lg:hidden xl:hidden/)
    expect(markup).not.toContain("That&#x27;s every")
  })
})

describe("an arrival batch in the shop", () => {
  const kantha = {
    handle: "arrived-kantha",
    title: "Kantha",
    arrived_on: "2026-12-11",
    note: null,
    count: 35,
  }

  it("lists the batch its address names, on a chip that removes it, and keeps it in the form", async () => {
    read.mockResolvedValue({ ...answer([piece(1), piece(2)], 2), batches: [kantha] })
    const markup = await shop({ batch: "arrived-kantha" })

    expect(read).toHaveBeenCalledWith({
      craft: [],
      type: [],
      price: [],
      batch: "arrived-kantha",
      sort: "newest",
      page: 1,
    })
    // Named by its day, as its pieces' badge names it; the shop without it is the bare shop.
    expect(markup).toMatch(/<a href="\/shop" aria-label="Remove filter: Arrived 11\u00a0Dec"/)
    // A sort or a tick sends the form, and the batch goes with it.
    expect(markup).toContain('<input type="hidden" name="batch" value="arrived-kantha"/>')
  })

  it("leaves the arrival badge off its cards, since its chip says when they arrived", async () => {
    read.mockResolvedValue({
      ...answer(
        [{ ...piece(1), badge: { kind: "arrived", label: "Arrived 11\u00a0Dec" }, left: 3 }],
        1
      ),
      batches: [kantha],
    })
    const markup = await shop({ batch: "arrived-kantha" })
    const [card] = markup.match(/<article\b.*?<\/article>/g) ?? []

    expect(card).not.toContain('data-slot="badge"')
    // The batch says nothing of the crafts in it, so the card keeps its own.
    expect(card).toContain(">Kantha, Birbhum</span>")
    expect(card).toContain(">3 left</span>")
  })

  it("gives a batch the stall doesn't list no chip and no field (ADR 0063)", async () => {
    read.mockResolvedValue({ ...answer([], 0), batches: [kantha] })
    const markup = await shop({ batch: "arrived-nothing" })

    expect(markup).not.toContain("Remove filter")
    expect(markup).not.toContain('name="batch"')
    expect(markup).toContain("No pieces match these filters")
  })

  it("draws a card's badge, then its craft and district, in its first line, and a small batch's count beside its price", async () => {
    read.mockResolvedValue(
      answer(
        [
          { ...piece(1), badge: { kind: "arrived", label: "Arrived 11\u00a0Dec" }, left: 3 },
          { ...piece(2), badge: { kind: "made_to_order", label: "Made to order" } },
          piece(3),
          { ...piece(4), craftLine: null },
        ],
        4
      )
    )
    const markup = await shop()
    const [first, second, third, fourth] = markup.match(/<article\b.*?<\/article>/g) ?? []

    // The first line is a row of its own, so the names of a row start on one line.
    expect(first).toMatch(
      /<div class="pt-3"><p class="[^"]*\bmin-h-6 flex-wrap\b[^"]*"><span data-slot="badge" class="[^"]*\bbg-rani\b[^"]*">Arrived 11\u00a0Dec<\/span><span class="text-small text-dust">Kantha, Birbhum<\/span><\/p><\/div><h2/
    )
    expect(first).toMatch(
      /<span aria-hidden="true" class="[^"]*\bbg-rani\b[^"]*"><\/span>3 left<\/span>/
    )
    expect(second).toMatch(
      /<span data-slot="badge" class="[^"]*\bborder-neem\b[^"]*">Made to order<\/span>/
    )
    expect(second).not.toContain(" left<")
    // With no badge the craft and district stand alone.
    expect(third).toMatch(
      /<div class="pt-3"><p[^>]*><span class="text-small text-dust">Kantha, Birbhum<\/span><\/p><\/div><h2/
    )
    // With neither the line holds nothing: the name sits 12 px under the photograph.
    expect(fourth).toMatch(/<div class="pt-3"><\/div><h2/)
  })
})

describe("the shop's Shop by type rail", () => {
  const STALL = [typeValue("Saree", 17), typeValue("Diary", 9), typeValue("Hat", 1)]
  const rail = (markup: string) =>
    markup.match(/<nav aria-label="Shop by type".*?<\/nav>/)?.[0] ?? ""
  const marked = (markup: string) =>
    [...rail(markup).matchAll(/<a href="([^"]*)" aria-current="page"/g)].map(([, href]) => href)

  beforeEach(() => {
    itemTypes.mockResolvedValue(STALL)
  })

  it("heads the page, over the trail, with the whole stall's types", async () => {
    read.mockResolvedValue(answer([piece(1)], 1))
    const markup = await shop()

    expect([...rail(markup).matchAll(/<a href="([^"]*)"/g)].map(([, href]) => href)).toEqual([
      "/shop?type=saree",
      "/shop?type=diary",
      "/shop?type=hat",
    ])
    expect(marked(markup)).toEqual([])
    expect(markup.indexOf('aria-label="Shop by type"')).toBeLessThan(
      markup.indexOf('aria-label="Breadcrumb"')
    )
  })

  it("marks the one type the address filters by, in any order and on any page of it", async () => {
    read.mockResolvedValue(answer([piece(1)], 49, 2))
    expect(marked(await shop({ type: "diary" }))).toEqual(["/shop?type=diary"])
    expect(marked(await shop({ type: "hat", sort: "price_asc", page: "2" }))).toEqual([
      "/shop?type=hat",
    ])
  })

  it("stays, with no tile marked, under any other filter, and over a listing with no match", async () => {
    read.mockResolvedValue(answer([], 0))
    const others: Record<string, string | string[]>[] = [
      { type: ["saree", "diary"] },
      { type: "saree", price: "under-1000" },
      { type: "lamp" },
      { batch: "arrived-kantha" },
    ]
    for (const params of others) {
      const markup = await shop(params)
      expect(rail(markup)).toContain("/shop?type=saree")
      expect(marked(markup)).toEqual([])
    }
  })
})
