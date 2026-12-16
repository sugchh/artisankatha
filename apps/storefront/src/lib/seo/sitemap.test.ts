import { describe, expect, it } from "vitest"

import { robotsFor, sitemapFor } from "./sitemap"

// The one sitemap and the robots file (04 E.9): the home, the shop, the
// crafts index and the information pages; every category the store serves and every craft with a
// content file; every listed piece with the real date its record last
// changed, and never a sold piece; while a post is published, the Blog's
// index, each of its numbered pages and every post, and nothing of the Blog
// while none is (ADR-271); robots keeps the personal and operational paths
// and the search out, and names the sitemap.
//
// The old repo's test, brought in lesson 98 (ADR 0104). The store's sitemap lists the pages it
// has: the home, the shop, the crafts index, every category, every craft with a content file and
// every piece the shop lists, with no dates. A piece's stock comes with the catalogue route (lesson
// 103, ADR 0110), so the sold-piece case runs. The old first case, with each entry's date, waits for
// Privacy and its dates (slice 78), and the Blog's cases for slice 70.

const ORIGIN = "https://artisankatha.test"

describe("sitemapFor", () => {
  // The store's own case, in the old first case's place.
  it("lists the home, the shop, the crafts, every category, every craft with a page and every piece, absolute on the origin", () => {
    expect(
      sitemapFor(ORIGIN, {
        pieces: [{ handle: "kantha-stole" }, { handle: "dokra-owl" }],
        categories: [{ handle: "textiles" }, { handle: "home-and-living" }],
        crafts: [{ handle: "kantha" }, { handle: "dokra" }],
      })
    ).toEqual([
      { url: `${ORIGIN}/` },
      { url: `${ORIGIN}/shop` },
      { url: `${ORIGIN}/crafts` },
      { url: `${ORIGIN}/help` },
      { url: `${ORIGIN}/policies/delivery-and-returns` },
      { url: `${ORIGIN}/policies/cash-on-delivery` },
      { url: `${ORIGIN}/policies/terms` },
      { url: `${ORIGIN}/policies/grievance` },
      { url: `${ORIGIN}/about` },
      { url: `${ORIGIN}/shop/textiles` },
      { url: `${ORIGIN}/shop/home-and-living` },
      { url: `${ORIGIN}/crafts/kantha` },
      { url: `${ORIGIN}/crafts/dokra` },
      { url: `${ORIGIN}/products/kantha-stole` },
      { url: `${ORIGIN}/products/dokra-owl` },
    ])
  })

  // A waiting case's input goes through a variable, so TypeScript checks only what the store
  // reads today and lets the keys of later slices through.
  it.skip("slice 78: lists the pages, Privacy among them, the categories, the crafts and the pieces, absolute on the origin", () => {
    const input = {
      pieces: [
        { handle: "kantha-stole", updated_at: "2026-09-29T14:58:59.201Z" },
        { handle: "dokra-owl", updated_at: "2026-09-28T09:12:03.004Z" },
      ],
      categories: [
        { handle: "textiles", updated_at: "2026-09-27T08:00:00.000Z" },
        { handle: "home-and-living", updated_at: "2026-09-26T08:00:00.000Z" },
      ],
      crafts: [{ handle: "kantha" }, { handle: "dokra" }],
      posts: [],
    }
    expect(sitemapFor(ORIGIN, input)).toEqual([
      { url: `${ORIGIN}/` },
      { url: `${ORIGIN}/shop` },
      { url: `${ORIGIN}/crafts` },
      { url: `${ORIGIN}/help` },
      { url: `${ORIGIN}/policies/delivery-and-returns` },
      { url: `${ORIGIN}/policies/cash-on-delivery` },
      { url: `${ORIGIN}/policies/terms` },
      { url: `${ORIGIN}/privacy` },
      { url: `${ORIGIN}/policies/grievance` },
      { url: `${ORIGIN}/about` },
      { url: `${ORIGIN}/shop/textiles`, lastModified: "2026-09-27T08:00:00.000Z" },
      { url: `${ORIGIN}/shop/home-and-living`, lastModified: "2026-09-26T08:00:00.000Z" },
      { url: `${ORIGIN}/crafts/kantha` },
      { url: `${ORIGIN}/crafts/dokra` },
      { url: `${ORIGIN}/products/kantha-stole`, lastModified: "2026-09-29T14:58:59.201Z" },
      { url: `${ORIGIN}/products/dokra-owl`, lastModified: "2026-09-28T09:12:03.004Z" },
    ])
  })

  it("never lists a piece's reviews page, which stays out of the index (ADR-272, ADR-289)", () => {
    const urls = sitemapFor(ORIGIN, {
      pieces: [{ handle: "bird-vine-medallion-bedspread" }],
      categories: [],
      crafts: [],
    }).map((entry) => entry.url)

    expect(urls).toContain(`${ORIGIN}/products/bird-vine-medallion-bedspread`)
    expect(urls.filter((url) => url.includes("/reviews"))).toEqual([])
  })

  it("leaves a sold piece out, and keeps a reserved or made-to-order one", () => {
    const input = {
      pieces: [
        { handle: "sold-owl", availability: "sold_out", available_quantity: 0 },
        { handle: "held-stole", availability: "temporarily_reserved", available_quantity: 0 },
        { handle: "ordered-mask", availability: "made_to_order" },
      ],
      categories: [],
      crafts: [],
      posts: [],
      // A literal, so TypeScript reads each availability as its state and not as any text.
    } as const
    const urls = sitemapFor(ORIGIN, input).map((entry) => entry.url)

    expect(urls).not.toContain(`${ORIGIN}/products/sold-owl`)
    expect(urls).toContain(`${ORIGIN}/products/held-stole`)
    expect(urls).toContain(`${ORIGIN}/products/ordered-mask`)
  })

  it.skip("slice 70: lists the Blog's index, each of its numbered pages and every post while a post is published", () => {
    const handles = [
      "how-a-dokra-figure-is-cast",
      "kantha-began-with-worn-out-saris",
      "masks-for-chaitra-parva",
      "where-sabai-grows",
      "what-each-old-kantha-was-for",
      "how-a-chhau-mask-is-made",
      "dusting-a-sabai-basket",
      "keeping-a-sabai-basket-dry",
    ]
    const input = {
      pieces: [],
      categories: [],
      crafts: [],
      posts: handles.map((handle) => ({ handle })),
    }
    const urls = sitemapFor(ORIGIN, input).map((entry) => entry.url)

    // Eight posts fill two pages of seven: the Blog's own address, page 2,
    // then each post, undated; never a topic's page, which is not indexed.
    expect(urls.slice(10)).toEqual([
      `${ORIGIN}/blog`,
      `${ORIGIN}/blog?page=2`,
      `${ORIGIN}/blog/how-a-dokra-figure-is-cast`,
      `${ORIGIN}/blog/kantha-began-with-worn-out-saris`,
      `${ORIGIN}/blog/masks-for-chaitra-parva`,
      `${ORIGIN}/blog/where-sabai-grows`,
      `${ORIGIN}/blog/what-each-old-kantha-was-for`,
      `${ORIGIN}/blog/how-a-chhau-mask-is-made`,
      `${ORIGIN}/blog/dusting-a-sabai-basket`,
      `${ORIGIN}/blog/keeping-a-sabai-basket-dry`,
    ])
  })

  it.skip("slice 70: names the Blog's index alone, with no numbered page, while its posts fit one page", () => {
    const input = {
      pieces: [],
      categories: [],
      crafts: [],
      posts: [{ handle: "how-a-dokra-figure-is-cast" }],
    }
    const entries = sitemapFor(ORIGIN, input)

    expect(entries.filter((entry) => entry.url.startsWith(`${ORIGIN}/blog`))).toEqual([
      { url: `${ORIGIN}/blog` },
      { url: `${ORIGIN}/blog/how-a-dokra-figure-is-cast` },
    ])
  })

  it.skip("slice 70: leaves the Blog out while no post is published", () => {
    const input = { pieces: [], categories: [], crafts: [], posts: [] }
    const urls = sitemapFor(ORIGIN, input).map((entry) => entry.url)

    expect(urls).toHaveLength(10)
    expect(urls.filter((url) => url.startsWith(`${ORIGIN}/blog`))).toEqual([])
  })

  // The store's own case: Medusa takes any text as a handle, and the store opens a page only for a
  // handle of letters, digits and dashes (isHandle). An "&" would break the file's XML.
  it("lists only the handles a page answers for, so the file stays valid XML", () => {
    const urls = sitemapFor(ORIGIN, {
      pieces: [{ handle: "dokra-owl" }, { handle: "दीया-लैंप" }, { handle: "../../account" }],
      categories: [{ handle: "home-&-living" }, { handle: "textiles" }],
      crafts: [],
    }).map((entry) => entry.url)

    // After the pages whose addresses are written here.
    expect(urls.slice(urls.indexOf(`${ORIGIN}/about`) + 1)).toEqual([
      `${ORIGIN}/shop/textiles`,
      `${ORIGIN}/products/dokra-owl`,
    ])
  })

  it("joins the paths to an origin written with a trailing slash", () => {
    const [home, shop] = sitemapFor(`${ORIGIN}/`, { pieces: [], categories: [], crafts: [] })
    expect(home?.url).toBe(`${ORIGIN}/`)
    expect(shop?.url).toBe(`${ORIGIN}/shop`)
  })
})

describe("robotsFor", () => {
  it("allows the store, keeps the bag, checkout, order, search and API paths out, and names the sitemap", () => {
    expect(robotsFor(ORIGIN)).toEqual({
      rules: {
        userAgent: "*",
        allow: "/",
        disallow: ["/bag", "/checkout", "/order", "/search", "/api"],
      },
      sitemap: `${ORIGIN}/sitemap.xml`,
    })
  })
})
