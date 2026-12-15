import { toPaise } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Listing } from "@/lib/catalogue"
import { craftValue, listing, photo, typeValue } from "@/lib/catalogue.fixtures"
import { readCraftContent, type CraftContentDTO } from "@/lib/content"
import { readCatalog } from "@/lib/data/pieces"
import type { Piece } from "@/lib/piece"

import CraftPage, { generateMetadata } from "./page"

// A craft's page as the server draws it, with the catalogue's read stubbed and the craft's content
// file handed over by each case. The old CraftPageContent cases of sections.test.tsx, then the old
// "on a craft page" cases of listing-page.test.tsx, over the owner's decisions of 14 and 15 December
// 2026: a craft's page lists only pieces for sale, so no card is sold, the figures count what can be
// bought, and no newest batch is named; and the registry records no GI fact, so none is drawn. The
// old newest pieces under an empty filtered result aren't this store's (ADR 0063).

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string | { pathname?: string; search?: string; hash?: string }
  }) => {
    const address =
      typeof href === "string"
        ? href
        : `${href.pathname}${href.search ?? ""}${href.hash ? `#${href.hash}` : ""}`
    return (
      <a href={address} {...rest}>
        {children}
      </a>
    )
  },
}))
// getImageProps reads the build's image settings, which a test doesn't have: a stand-in hands back
// what it was asked for.
vi.mock("next/image", () => ({
  getImageProps: (asked: Record<string, unknown>) => ({ props: asked }),
}))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404")
  },
  useRouter: () => ({ push: () => undefined }),
}))
vi.mock("next/cache", () => ({ cacheLife: () => {} }))
vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.test" } }) }))
vi.mock("@/lib/data/pieces", () => ({ readCatalog: vi.fn() }))
vi.mock("@/lib/content", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/content")>()),
  readCraftContent: vi.fn(),
}))

const read = vi.mocked(readCatalog)
const content = vi.mocked(readCraftContent)

const craftContent = (over: Partial<CraftContentDTO> = {}): CraftContentDTO => ({
  hero: null,
  summary: "Stories painted frame by frame on long scrolls.",
  sources: [
    {
      title: "Bengal Patachitra, application 564",
      publisher: "Intellectual Property India",
      url: "https://example.org/odop",
      accessed_on: "2026-09-28",
    },
  ],
  last_updated: "2026-10-21",
  body: "The scrolls are sung.\n\n### How they're made\n\nThe paper is joined first.\n",
  ...over,
})

const KANTHA = craftValue("kantha", 35)

const pieces = (count: number): Piece[] =>
  Array.from({ length: count }, (_, index) => ({
    handle: `piece-${index + 1}`,
    title: `Piece ${index + 1}`,
    craftLine: "Kantha, Birbhum",
    price: toPaise(1250),
    photo: `https://media.localhost/piece-${index + 1}.webp`,
    badge: { kind: "one_of_a_kind", label: "One of a kind" } as const,
    left: null,
  }))

/** The whole stall: the crafts with pieces for sale. Pattachitra's last piece has sold. */
const STALL = listing(pieces(24), {
  total: 73,
  facets: {
    craft: [KANTHA, craftValue("dokra", 11), craftValue("sabai", 14)],
    type: [],
    price: [],
  },
})

/** Answers the stall for a read that names no craft, and the craft's own pieces otherwise. */
const readCraft = (answer: (query: Parameters<typeof readCatalog>[0]) => Listing) =>
  read.mockImplementation(async (query = {}) => (query.in_craft ? answer(query) : STALL))

const render = async (handle: string, search: Record<string, string | string[]> = {}) =>
  renderToStaticMarkup(
    await CraftPage({ params: Promise.resolve({ handle }), searchParams: Promise.resolve(search) })
  )

beforeEach(() => {
  read.mockReset()
  content.mockReset()
  content.mockResolvedValue(craftContent())
  readCraft(() => listing(pieces(5)))
})

describe("a craft's page", () => {
  it("writes Home, Crafts of India and the craft as its trail and its BreadcrumbList", async () => {
    const markup = await render("pattachitra")
    expect(markup).toContain(
      '"itemListElement":[' +
        '{"@type":"ListItem","position":1,"name":"Home","item":"https://artisankatha.test/"},' +
        '{"@type":"ListItem","position":2,"name":"Crafts of India","item":"https://artisankatha.test/crafts"},' +
        '{"@type":"ListItem","position":3,"name":"Pattachitra","item":"https://artisankatha.test/crafts/pattachitra"}]'
    )
    expect(markup).toMatch(/<nav aria-label="Breadcrumb"/)
    expect(markup).toContain('href="/crafts"')
  })

  it("answers not found for a handle the registry does not hold, before reading any file", async () => {
    for (const handle of ["katha", "Kantha", "../../etc/passwd"]) {
      await expect(render(handle)).rejects.toThrow(/404/)
    }
    expect(content).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
  })

  it("answers not found for a registry craft whose content file is missing", async () => {
    content.mockResolvedValue(null)
    await expect(render("kantha")).rejects.toThrow(/404/)
    expect(content).toHaveBeenCalledWith("kantha")
  })

  it("opens with the aside, both names, the summary and the figures, then the history and the pieces", async () => {
    const markup = await render("pattachitra")
    expect(markup).toMatch(
      /<p lang="hi-Latn"[^>]*>Aaiye, dekhiye!<\/p><h1[^>]*>Pattachitra <span lang="bn"[^>]*>পটচিত্র<\/span><\/h1>/
    )
    expect(markup).toContain("Stories painted frame by frame on long scrolls.")
    // The count leads to the pieces it counts, whose section stands under the story.
    expect(markup).toMatch(
      /<dt[^>]*>pieces for sale<\/dt><dd[^>]*><a href="#pieces" aria-label="5 pieces for sale"[^>]*>5<\/a><\/dd>/
    )
    expect(markup).toMatch(/<dt[^>]*>West Bengal<\/dt><dd[^>]*>Paschim Medinipur<\/dd>/)
    expect(markup.match(/<dt/g)).toHaveLength(2)

    const history = markup.indexOf('id="about-heading"')
    const listed = markup.indexOf('<section id="pieces" aria-labelledby="pieces-heading"')
    expect(history).toBeGreaterThan(0)
    expect(listed).toBeGreaterThan(history)
    // With no photograph the history sits beside the words from 1,024 px.
    expect(markup).toMatch(
      /<section aria-labelledby="about-heading" class="[^"]*\blg:col-start-8 lg:col-end-13\b[^"]*">/
    )
    expect(markup).toMatch(/<h2 id="about-heading"[^>]*>About Pattachitra<\/h2>/)
    // Below 1,024 px the history is an accordion row of the same name, which opens with the page.
    expect(markup).toMatch(
      /<details open="" class="group[^"]*"><summary[^>]*lg:hidden[^>]*>About Pattachitra/
    )
    expect(markup).toContain("The paper is joined first.")
    expect(markup).toContain(">Sources</h3>")
    expect(markup).toContain(
      '<a href="https://example.org/odop">Bengal Patachitra, application 564</a>, Intellectual Property India, read on 28 September 2026.'
    )
    // No photograph is supplied, so no figure and no caption; and nothing links to a credits page.
    expect(markup).not.toContain("<figure")
    expect(markup).not.toMatch(/href="[^"]*credit/i)
  })

  it("shows the craft's photograph beside its words, with its credit as a caption only when the licence requires attribution", async () => {
    const hero = {
      ...photo("pata-making"),
      alt: "Painting a pata",
      credit: "Photo: Anjali Sen",
      requires_attribution: true,
    }
    content.mockResolvedValue(craftContent({ hero }))
    const captioned = await render("pattachitra")
    expect(captioned).toMatch(
      /<figure[^>]*>.*<img[^>]*alt="Painting a pata".*<figcaption[^>]*>Photo: Anjali Sen<\/figcaption><\/figure>/
    )
    // The page's largest image, so it is fetched first.
    expect(captioned).toMatch(/<img[^>]*alt="Painting a pata"[^>]*fetchPriority="high"/)

    content.mockResolvedValue(craftContent({ hero: { ...hero, requires_attribution: false } }))
    const plain = await render("pattachitra")
    expect(plain).toContain('alt="Painting a pata"')
    expect(plain).not.toContain("<figcaption")
    expect(plain).not.toContain("Photo: Anjali Sen")
    // The photograph takes the place beside the words, so the history is a row of its own after it.
    expect(plain).toMatch(/<figure class="order-first[^"]*lg:col-start-8/)
    expect(plain).toMatch(
      /<section aria-labelledby="about-heading" class="[^"]*\blg:grid lg:grid-cols-12\b/
    )
  })
})

describe("a craft's pieces", () => {
  it("are the craft's own, whatever craft the address names, with the filters and the order it asks for", async () => {
    await render("kantha", { craft: "dokra", type: "saree", sort: "price_asc" })
    expect(read).toHaveBeenCalledWith({
      in_craft: "kantha",
      craft: [],
      type: ["saree"],
      price: [],
      batch: null,
      sort: "price_asc",
      page: 1,
    })
    // The stall names the other crafts. While filters apply, the craft's every piece is read too,
    // for the figures, the end panel and an empty result's newest pieces.
    expect(read).toHaveBeenCalledWith()
    expect(read).toHaveBeenCalledWith({ in_craft: "kantha" })
    expect(read).toHaveBeenCalledTimes(3)
  })

  it("are headed by their count as the section's h2, in a form to the craft's path that offers no craft", async () => {
    readCraft(() =>
      listing(pieces(3), {
        facets: {
          craft: [KANTHA],
          type: [
            typeValue("Saree", 5, { plural: "sarees" }),
            typeValue("Stole", 5, { plural: "stoles" }),
          ],
          price: [],
        },
      })
    )
    const markup = await render("kantha", { craft: "dokra", type: ["saree", "stole"] })
    // Under two item types the count stays the craft's pieces. The status round it names the order
    // too, for a screen reader (ADR 0058).
    expect(markup).toMatch(
      /<div role="status"[^>]*><h2 id="pieces-heading" class="[^"]*">3 Kantha pieces<\/h2><span class="sr-only">, newest first<\/span><\/div>/
    )
    expect(markup.match(/role="status"/g)).toHaveLength(1)
    // The form and its links land on the pieces, past the opening and the history.
    expect(markup).toMatch(/<form[^>]* action="\/crafts\/kantha#pieces"/)
    expect(markup).not.toContain('name="craft"')
    expect(markup).not.toContain("Remove filter: Dokra")
    expect(markup).toMatch(
      /<a href="\/crafts\/kantha\?type=stole#pieces" aria-label="Remove filter: Saree"/
    )
    expect(markup).toMatch(
      /<a href="\/crafts\/kantha\?type=saree#pieces" aria-label="Remove filter: Stole"/
    )
    expect(markup).toMatch(/<a href="\/crafts\/kantha#pieces"[^>]*>Clear all filters<\/a>/)
    // The page names its craft, so its cards leave out the craft and district and keep their badges.
    expect(markup.match(/<h3 class="text-body/g)).toHaveLength(3)
    expect(markup).not.toContain("Kantha, Birbhum")
    expect(markup.match(/>One of a kind</g)).toHaveLength(3)
    expect(markup.match(/<h1/g)).toHaveLength(1)
  })

  it("close their last page with the end panel: every piece of the craft, then the other crafts", async () => {
    const markup = await render("kantha")
    expect(markup).toContain("That&#x27;s every Kantha piece in the stall")
    // In the stall's order, which holds no craft whose last piece has sold.
    expect(markup).toContain("2 more crafts: Dokra and Sabai.")
    expect(markup).toMatch(/<a href="\/crafts"[^>]*>See all crafts<\/a>/)
  })

  it("name the one item type applied in their count and the end panel's title, and lead to all of the craft's pieces", async () => {
    const types = [
      typeValue("Saree", 17, { plural: "sarees" }),
      typeValue("Diary", 9, { plural: "diaries" }),
    ]
    readCraft((query) =>
      query?.type?.length
        ? listing(pieces(9), { facets: { craft: [KANTHA], type: types, price: [] } })
        : listing(pieces(24), { total: 35 })
    )
    const markup = await render("kantha", { type: "diary", sort: "price_asc" })
    expect(markup).toMatch(/<h2 id="pieces-heading" class="[^"]*">9 diaries<\/h2>/)
    expect(markup).toContain("That&#x27;s every diary that matches")
    expect(markup).toContain("26 more Kantha pieces wait outside your filters.")
    expect(markup).toMatch(
      /<a href="\/crafts\/kantha\?sort=price_asc#pieces"[^>]*>See all 35 Kantha pieces<\/a>/
    )
    // The figure counts every piece for sale, whatever the filters.
    expect(markup).toMatch(/<dt[^>]*>pieces for sale<\/dt><dd[^>]*><a [^>]*>35<\/a><\/dd>/)

    // Under two item types both count the craft's pieces.
    const two = await render("kantha", { type: ["diary", "saree"] })
    expect(two).toMatch(/<h2 id="pieces-heading"[^>]*>9 Kantha pieces<\/h2>/)
    expect(two).toContain("That&#x27;s every piece that matches")
    expect(two).toContain("26 more Kantha pieces wait outside your filters.")
  })

  it("wait for their photographs until they near the screen, since the story stands above them", async () => {
    const images = (await render("kantha")).match(/<img[^>]*>/g) ?? []
    expect(images).toHaveLength(5)
    for (const image of images) expect(image).toMatch(/loading="lazy"(?!.*fetchPriority)/)
  })

  it("show no end panel before the last page, and no page past it", async () => {
    readCraft(() => listing(pieces(24), { total: 35 }))
    const first = await render("kantha")
    expect(first).not.toContain("That&#x27;s every")
    expect(first).toMatch(/<a href="\/crafts\/kantha\?page=2#pieces"[^>]*aria-label="Page 2"/)

    readCraft(() => listing([], { total: 35, page: 9 }))
    await expect(render("kantha", { page: "9" })).rejects.toThrow(/404/)
  })

  it("say so once every one has sold, one heading down, and send the shopper to every piece", async () => {
    readCraft(() => listing([]))
    const markup = await render("kantha")
    expect(markup).toMatch(/<h2 id="pieces-heading"[^>]*>0 Kantha pieces<\/h2>/)
    expect(markup).toMatch(/<h3[^>]*>No pieces here right now<\/h3>/)
    expect(markup).toMatch(/<a href="\/shop"[^>]*>See all pieces<\/a>/)
    expect(markup).not.toContain("<form")
  })

  it("say that no piece matches the filters one heading down too, with no end panel", async () => {
    readCraft((query) => (query?.type?.length ? listing([]) : listing(pieces(2))))
    const markup = await render("kantha", { type: "basket" })
    expect(markup).toMatch(/<h3[^>]*>No pieces match these filters<\/h3>/)
    expect(markup).not.toContain("That&#x27;s every")
  })
})

describe("a craft's metadata", () => {
  const metadata = (handle: string, search: Record<string, string> = {}) =>
    generateMetadata({
      params: Promise.resolve({ handle }),
      searchParams: Promise.resolve(search),
    })

  it("is its name, its summary, its own address and its newest piece's photograph", async () => {
    const kantha = await metadata("kantha")
    expect(kantha).toMatchObject({
      title: "Kantha",
      description: "Stories painted frame by frame on long scrolls.",
      alternates: { canonical: "/crafts/kantha" },
      robots: { index: true, follow: true },
    })
    expect(kantha).toHaveProperty("openGraph.images.0.alt", "kantha")
    expect(await metadata("kantha", { type: "diary" })).toMatchObject({
      alternates: { canonical: "/crafts/kantha" },
      robots: { index: false, follow: true },
    })
  })

  it("is not found's for a handle no craft has", async () => {
    expect(await metadata("katha")).toEqual({ title: "Page not found" })
  })
})
