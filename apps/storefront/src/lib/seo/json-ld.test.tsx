import { paise, type AvailabilityState } from "@artisankatha/shared"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { product, variant } from "@/lib/catalogue.fixtures"
import type { LiveStock } from "@/lib/piece"

import {
  JsonLd,
  breadcrumbJsonLd,
  organizationJsonLd,
  productJsonLd,
  serializeJsonLd,
  websiteJsonLd,
} from "./json-ld"

// The structured data (04 E.9): the store as an Organization and the site
// as a WebSite on the home; on the product page one Offer per variant, an
// AggregateOffer when the prices differ, and the availability states; on a
// post's page the post as an article (ADR-271); the breadcrumb trail; and
// the escaped script that carries them.
//
// The old repo's test, brought in lesson 98 (ADR 0104). A piece is the catalogue's product
// answer since lesson 106, with a SKU for each variant (ADR 0114), and its stock is what the stall
// can sell now (ADR 0076), else the answer's own. Cases wait for what comes later: the Blog (70)
// and a piece's reviews (75).

const ORIGIN = "https://artisankatha.test"

/** No count read at this request: each variant reads as the cached answer has it. */
const UNREAD: LiveStock = new Map()

describe("articleJsonLd", () => {
  it.skip("slice 70: writes a BlogPosting with its title, summary, cover, published date and address, signed by the stall", () => {
    // @ts-expect-error slice 70 brings articleJsonLd and a post
    expect(articleJsonLd(post(), ORIGIN)).toEqual({
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: "How a Dokra figure is cast",
      description:
        "It starts as threads of beeswax laid over a clay core. In the furnace the wax runs out and the metal takes its place.",
      image: ["https://media.localhost/blog/post_1/dokra-doli.webp"],
      datePublished: "2026-10-10T04:30:00.000Z",
      author: {
        "@type": "Organization",
        name: "ArtisanKatha Editorial",
        url: `${ORIGIN}/`,
      },
      url: `${ORIGIN}/blog/how-a-dokra-figure-is-cast`,
    })
  })

  it.skip("slice 70: names a byline the operator wrote as a person, with no page of their own", () => {
    // @ts-expect-error slice 70 brings articleJsonLd and a post
    const data = articleJsonLd(post({ byline: "Mitali Das" }), `${ORIGIN}/`)
    expect(data).toMatchObject({ url: `${ORIGIN}/blog/how-a-dokra-figure-is-cast` })
    expect((data as { author?: unknown }).author).toEqual({ "@type": "Person", name: "Mitali Das" })
  })
})

describe("productJsonLd", () => {
  it("writes a Product with its one Offer, the brand, the origin and the condition", () => {
    expect(productJsonLd(product(), UNREAD, ORIGIN)).toEqual({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Kantha stole in indigo",
      description:
        "An indigo stole quilted with rows of running stitch. The border carries a line of birds.",
      image: ["https://media.localhost/kantha-stole-1.webp"],
      sku: "KANTHA-STL-001",
      brand: { "@type": "Brand", name: "ArtisanKatha" },
      countryOfOrigin: "IN",
      itemCondition: "https://schema.org/NewCondition",
      offers: {
        "@type": "Offer",
        sku: "KANTHA-STL-001",
        url: `${ORIGIN}/products/kantha-stole`,
        price: "5190",
        priceCurrency: "INR",
        availability: "https://schema.org/InStock",
        itemCondition: "https://schema.org/NewCondition",
      },
    })
  })

  // The store's own case: the stock line's states as an Offer's availability, from the state read
  // at this request (ADR 0137).
  it("is out of stock at none left, and in stock while some are left, held by others or uncapped", () => {
    const availability = (state: AvailabilityState, available: number | null) => {
      const live = new Map([["variant_1", { state, available_quantity: available }]])
      const offers = productJsonLd(product(), live, ORIGIN).offers
      return "availability" in offers ? offers.availability : null
    }
    expect(availability("sold_out", 0)).toBe("https://schema.org/OutOfStock")
    expect(availability("in_stock", 1)).toBe("https://schema.org/InStock")
    expect(availability("temporarily_reserved", 0)).toBe("https://schema.org/InStock")
    expect(availability("in_stock", null)).toBe("https://schema.org/InStock")
  })

  // The store's own case: a piece's description and photographs may be missing.
  it("leaves out a description and photographs the piece doesn't have", () => {
    const bare = product({ product: { description: null, images: [] } })
    const data = productJsonLd(bare, UNREAD, ORIGIN)
    expect(data).not.toHaveProperty("description")
    expect(data).toMatchObject({ image: [] })
  })

  it("wraps differing prices in an AggregateOffer, each offer at its variant's URL", () => {
    const dto = product({
      variants: [
        variant({ id: "v1", sku: "KANTHA-SAR-017", price_paise: paise(330000) }),
        variant({
          id: "v2",
          sku: "KANTHA-SAR-018",
          price_paise: paise(380000),
          availability: "sold_out",
          available_quantity: 0,
        }),
      ],
    })
    expect(productJsonLd(dto, UNREAD, ORIGIN)).toMatchObject({
      offers: {
        "@type": "AggregateOffer",
        lowPrice: "3300",
        highPrice: "3800",
        priceCurrency: "INR",
        offerCount: 2,
        offers: [
          {
            url: `${ORIGIN}/products/kantha-stole?variant=v1`,
            availability: "https://schema.org/InStock",
          },
          {
            url: `${ORIGIN}/products/kantha-stole?variant=v2`,
            availability: "https://schema.org/OutOfStock",
          },
        ],
      },
    })
  })

  it("maps made to order to PreOrder", () => {
    const dto = product({
      variants: [variant({ availability: "made_to_order", available_quantity: 3 })],
    })
    expect(productJsonLd(dto, UNREAD, ORIGIN)).toMatchObject({
      offers: { availability: "https://schema.org/PreOrder" },
    })
  })
})

// The piece's reviews for search engines (ADR-272, ADR-288): the published
// reviews of the piece itself that its page shows, each with its rating,
// its byline as the page shows it and its words, and from 10 of its own
// their aggregate rating; never a review of the craft's other pieces, which
// the page shows as fill but which are not reviews of this product.
describe("productJsonLd with reviews", () => {
  const RATED = (value: number) => ({
    "@type": "Rating",
    ratingValue: value,
    bestRating: 5,
    worstRating: 1,
  })

  it.skip("slice 75: carries the piece's own reviews its page shows, and no aggregate rating below 10 of them", () => {
    // @ts-expect-error slice 75 brings a piece's reviews
    const data = productJsonLd(product(), UNREAD, ORIGIN, reviewSection())

    expect(data).toMatchObject({ "@type": "Product", name: "Kantha stole in indigo" })
    expect((data as { review?: unknown }).review).toEqual([
      {
        "@type": "Review",
        reviewRating: RATED(5),
        author: { "@type": "Person", name: "Meera, Kolkata" },
        reviewBody:
          "Bought it for my mother, who still writes her shopping lists by hand. The blue is a little softer than in the photos, which she preferred, and the stitching on the cover is small and even.",
      },
      {
        "@type": "Review",
        reviewRating: RATED(4),
        author: { "@type": "Person", name: "Ananya, Pune" },
        reviewBody:
          "It took a while to reach Pune but came well wrapped. The cloth cover is softer than I expected and has picked up some wear at the corners after a month in my bag. Still using it every day.",
      },
    ])
    // Farah's review of the Forest Green Floral Diary is the craft's fill.
    expect(JSON.stringify(data)).not.toContain("Farah")
    expect(data).not.toHaveProperty("aggregateRating")
  })

  it.skip("slice 75: adds the aggregate rating of the piece's own from 10 of them", () => {
    const own = [
      // @ts-expect-error slice 75 brings a review's card
      reviewCard({ id: "a" }),
      // @ts-expect-error slice 75 brings a review's card
      reviewCard({ id: "b", rating: 4 }),
      // @ts-expect-error slice 75 brings a review's card
      reviewCard({ id: "c" }),
    ]
    const data = productJsonLd(
      product(),
      UNREAD,
      ORIGIN,
      // @ts-expect-error slice 75 brings a piece's reviews
      reviewSection({
        own: { count: 12, reviews: own },
        craft: { count: 0, reviews: [] },
        total: 12,
        average: { rating: 4.3, count: 12 },
      })
    )

    expect((data as { review?: unknown[] }).review).toHaveLength(3)
    expect(data).toMatchObject({
      aggregateRating: {
        "@type": "AggregateRating",
        ratingValue: 4.3,
        reviewCount: 12,
        bestRating: 5,
        worstRating: 1,
      },
    })
  })

  it.skip("slice 75: carries no review while the page shows only the craft's, or no section", () => {
    // @ts-expect-error slice 75 brings a piece's reviews
    const fill = reviewSection({
      own: { count: 0, reviews: [] },
      // @ts-expect-error slice 75 brings a review's card
      craft: { count: 3, reviews: [craftReviewCard()] },
      total: 3,
    })

    // @ts-expect-error slice 75 brings a piece's reviews
    expect(productJsonLd(product(), UNREAD, ORIGIN, fill)).not.toHaveProperty("review")
    // @ts-expect-error slice 75 brings a piece's reviews
    expect(productJsonLd(product(), UNREAD, ORIGIN, null)).toEqual(
      productJsonLd(product(), UNREAD, ORIGIN)
    )
    expect(productJsonLd(product(), UNREAD, ORIGIN)).not.toHaveProperty("review")
  })
})

describe("organizationJsonLd", () => {
  it("names the store by its trade name, at the home, with its icon for a logo", () => {
    expect(organizationJsonLd(ORIGIN)).toEqual({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "ArtisanKatha",
      url: `${ORIGIN}/`,
      logo: `${ORIGIN}/apple-icon.png`,
    })
  })
})

describe("websiteJsonLd", () => {
  it("names the site at the home, with no search action (the search page stays out of the index)", () => {
    expect(websiteJsonLd(`${ORIGIN}/`)).toEqual({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "ArtisanKatha",
      url: `${ORIGIN}/`,
    })
  })
})

describe("breadcrumbJsonLd", () => {
  it("numbers the trail from one, each item absolute", () => {
    expect(
      breadcrumbJsonLd(
        [
          { name: "Home", path: "/" },
          { name: "Textiles", path: "/shop/textiles" },
        ],
        ORIGIN
      )
    ).toEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${ORIGIN}/` },
        { "@type": "ListItem", position: 2, name: "Textiles", item: `${ORIGIN}/shop/textiles` },
      ],
    })
  })
})

describe("JsonLd", () => {
  it("escapes '<' so a title can never close the script", () => {
    expect(serializeJsonLd({ name: "</script><b>" })).toBe('{"name":"\\u003c/script>\\u003cb>"}')
    const markup = renderToStaticMarkup(<JsonLd data={{ name: "</script>" }} />)
    expect(markup).toBe('<script type="application/ld+json">{"name":"\\u003c/script>"}</script>')
  })
})
