import type { SearchParams } from "@artisankatha/shared"
import { describe, expect, it, vi } from "vitest"

import { pieceDetail } from "@/lib/piece.fixtures"

import {
  absoluteUrl,
  listingMetadata,
  metaDescription,
  openGraphImage,
  productMetadata,
  urlRule,
} from "./canonical"

vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.test" } }) }))

// The canonical and robots rule, one test per row of its table, then a page's social card and a
// piece's metadata. The old repo's test, brought in lesson 98 with two changes (ADR 0104): its
// pieces are the store's own (lib/piece.fixtures.ts) in place of the old catalogue answer, and a
// card is 1,200 px wide, the size of Next.js's own list nearest a large card's. The cases of pages
// that come later wait for them: a craft's page (slice 41), the search page (42), a piece's reviews
// (75), and the image loader of the deployed store (33). Their bodies name what those slices bring
// under @ts-expect-error, since it doesn't exist yet.

describe("urlRule", () => {
  it("row 1: a listing with no query parameter, or only a page, is canonical to itself with the page, and indexed", () => {
    expect(urlRule("/shop", {})).toEqual({ canonical: "/shop", index: true })
    expect(urlRule("/shop/textiles", { page: "2" })).toEqual({
      canonical: "/shop/textiles?page=2",
      index: true,
    })
    expect(urlRule("/crafts/kantha", { page: "3" })).toEqual({
      canonical: "/crafts/kantha?page=3",
      index: true,
    })
    // The first page is the listing itself, and a page nobody can reach reads as it.
    expect(urlRule("/shop", { page: "1" })).toEqual({ canonical: "/shop", index: true })
    expect(urlRule("/shop", { page: "abc" })).toEqual({ canonical: "/shop", index: true })
  })

  it("row 2: a listing with any other query parameter is canonical to its path, and not indexed", () => {
    for (const params of [
      { craft: "kantha" },
      { type: ["saree", "stole"], page: "2" },
      { price: "under-1000" },
      { sort: "price_asc" },
      { q: "kantha" },
      { utm_source: "instagram" },
    ]) {
      expect(urlRule("/shop/textiles", params)).toEqual({
        canonical: "/shop/textiles",
        index: false,
      })
    }
  })

  it("row 3: a product page with a variant is canonical to the product's path, and indexed", () => {
    expect(urlRule("/products/kantha-stole", { variant: "var_1" })).toEqual({
      canonical: "/products/kantha-stole",
      index: true,
    })
    expect(urlRule("/products/kantha-stole", {})).toEqual({
      canonical: "/products/kantha-stole",
      index: true,
    })
  })
})

// The social card's photograph, through Next.js's own optimiser on the site's origin.
const STOLE = { url: "https://media.localhost/kantha-stole.webp", alt: "A kantha stole laid flat" }
const STOLE_CARD =
  "https://artisankatha.test/_next/image?url=https%3A%2F%2Fmedia.localhost%2Fkantha-stole.webp&w=1200&q=75"

describe("listingMetadata", () => {
  it("names the page past the first and writes the canonical and the robots directive, follow in both cases, with no social card of its own without a photograph", () => {
    // The shop and a category have no photograph of their own: they set no
    // openGraph, so Next gives them the brand card (ADR-250).
    expect(
      listingMetadata({
        name: "All pieces",
        description: "Every piece.",
        path: "/shop",
        params: { page: "2" },
      })
    ).toEqual({
      title: "All pieces, page 2",
      description: "Every piece.",
      alternates: { canonical: "/shop?page=2" },
      robots: { index: true, follow: true },
    })
    expect(
      listingMetadata({
        name: "Textiles",
        description: "Cloth.",
        path: "/shop/textiles",
        params: { craft: "kantha" },
      })
    ).toEqual({
      title: "Textiles",
      description: "Cloth.",
      alternates: { canonical: "/shop/textiles" },
      robots: { index: false, follow: true },
    })
  })

  it.skip("slice 41: carries a craft page's photograph as its social card, in place of the brand card", () => {
    expect(
      listingMetadata({
        name: "Kantha",
        description: "Running stitch.",
        path: "/crafts/kantha",
        params: {},
        // @ts-expect-error slice 41 gives a listing its photograph
        image: STOLE,
      }).openGraph
    ).toEqual({ images: [{ url: STOLE_CARD, alt: STOLE.alt }] })
  })

  // The store's own case: the old store's title never names the sort order (ADR 0058).
  it("names a sort order other than the newest first, between the listing's name and its page", () => {
    const title = (params: SearchParams) =>
      listingMetadata({ name: "All pieces", description: "Every piece.", path: "/shop", params })
        .title

    expect(title({ sort: "price_asc" })).toBe("All pieces, sorted by price, low to high")
    expect(title({ sort: "price_desc", page: "2" })).toBe(
      "All pieces, sorted by price, high to low, page 2"
    )
    // The newest first is the stall's own order, and a sort order the store doesn't offer reads
    // as the newest first.
    expect(title({ sort: "newest" })).toBe("All pieces")
    expect(title({ sort: "cheapest" })).toBe("All pieces")
  })
})

describe("openGraphImage", () => {
  it("serves the photograph from the store's own image path with its alt text, and sets nothing without one", () => {
    expect(openGraphImage(STOLE)).toEqual({
      openGraph: { images: [{ url: STOLE_CARD, alt: "A kantha stole laid flat" }] },
    })
    expect(openGraphImage(null)).toEqual({})
  })

  it.skip("slice 33: keeps the deployed store's edge path whole on the site's origin, its source's scheme included", () => {
    // @ts-expect-error slice 33 brings the deployed store's image loader
    const path = imageLoader({ src: "https://media.artisankatha.com/a.webp", width: 1280 })
    expect(absoluteUrl("https://artisankatha.com", path)).toBe(
      "https://artisankatha.com/cdn-cgi/image/width=1280,quality=75,format=auto/https://media.artisankatha.com/a.webp"
    )
  })
})

describe("craftPhoto", () => {
  const hero = { url: "https://media.localhost/kantha-hero.webp", alt: "Women stitching a kantha" }
  const piece = { url: "https://media.localhost/kantha-piece.webp", alt: "A kantha quilt" }
  const answer = {
    facets: { craft: [{ key: "kantha", label: "Kantha", count: 3, images: [piece] }] },
  }

  it.skip("slice 41: is the craft's hero photograph", () => {
    // @ts-expect-error slice 41 brings craftPhoto
    expect(craftPhoto(hero, "kantha", answer)).toEqual(hero)
  })

  it.skip("slice 41: without a hero, is the craft's newest listed piece's first photograph, and never another craft's", () => {
    // @ts-expect-error slice 41 brings craftPhoto
    expect(craftPhoto(null, "kantha", answer)).toEqual(piece)
    // @ts-expect-error slice 41 brings craftPhoto
    expect(craftPhoto(null, "dokra", answer)).toBeNull()
    // @ts-expect-error slice 41 brings craftPhoto
    expect(craftPhoto(null, "kantha", null)).toBeNull()
  })
})

describe("searchMetadata", () => {
  it.skip("slice 42: echoes the term or names the page, and is never indexed while its links are followed", () => {
    // @ts-expect-error slice 42 brings searchMetadata
    expect(searchMetadata("kantha stole")).toEqual({
      title: "Pieces matching kantha stole",
      robots: { index: false, follow: true },
    })
    // @ts-expect-error slice 42 brings searchMetadata
    expect(searchMetadata(null)).toEqual({
      title: "Search the stall",
      robots: { index: false, follow: true },
    })
  })
})

// A piece's reviews page (ADR-272, ADR-289): out of the sitemap and out of
// the index, every page of it, while its links to the piece and the craft's
// pieces are followed; titled by its piece, with the page past the first.
describe("reviewsMetadata", () => {
  it.skip("slice 75: titles the page by its piece, keeps it out of the index and names no canonical", () => {
    // @ts-expect-error slice 75 brings reviewsMetadata
    expect(reviewsMetadata(pieceDetail(), 1)).toEqual({
      title: "Reviews of Kantha stole in indigo",
      robots: { index: false, follow: true },
    })
    // @ts-expect-error slice 75 brings reviewsMetadata
    expect(reviewsMetadata(pieceDetail(), 2)).toEqual({
      title: "Reviews of Kantha stole in indigo, page 2",
      robots: { index: false, follow: true },
    })
  })
})

describe("productMetadata", () => {
  it("names the piece, takes the description's first sentence, points at the product path and carries the first photograph", () => {
    // The card's alt text is the piece's name, as the gallery's photographs have (ADR 0104).
    expect(
      productMetadata(
        pieceDetail({
          photos: [
            "https://media.localhost/kantha-stole-1.webp",
            "https://media.localhost/two.webp",
          ],
        })
      )
    ).toEqual({
      title: "Kantha stole in indigo",
      description: "An indigo stole quilted with rows of running stitch.",
      alternates: { canonical: "/products/kantha-stole" },
      robots: { index: true, follow: true },
      openGraph: {
        images: [
          {
            url: "https://artisankatha.test/_next/image?url=https%3A%2F%2Fmedia.localhost%2Fkantha-stole-1.webp&w=1200&q=75",
            alt: "Kantha stole in indigo",
          },
        ],
      },
    })
  })

  // The store's own case: the old fixtures always hold a photograph.
  it("sets no social card for a piece without a photograph, so the brand card stands", () => {
    expect(productMetadata(pieceDetail({ photos: [] }))).not.toHaveProperty("openGraph")
  })
})

describe("metaDescription", () => {
  it("is the description's first sentence, else the title", () => {
    expect(
      metaDescription({
        title: "Kantha stole",
        description: "An indigo stole quilted with rows of running stitch. Soft with wear.",
      })
    ).toBe("An indigo stole quilted with rows of running stitch.")
    expect(metaDescription({ title: "Kantha stole", description: null })).toBe("Kantha stole")
  })
})
