import { paise } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AddToBag } from "@/components/commerce/add-to-bag"
import type { Bag } from "@/lib/bag"
import { card, product, productImage, variant } from "@/lib/catalogue.fixtures"
import { readCraftContent, type CraftContentDTO } from "@/lib/content"
import { readViewerAvailability } from "@/lib/data/availability"
import { readBag } from "@/lib/data/bag"
import { readCraftCount, readProduct } from "@/lib/data/pieces"
import type { LiveStock } from "@/lib/piece"

import PiecePage from "./page"

// The old product-page.test.tsx, case by case (ADR 0114): a piece's page as the server draws it,
// with its reads stubbed. The old store's page streamed its buy block apart, and its gallery was a
// figure (ADR 0068); this store's page waits whole behind the loader (ADR 0159), so its cases read
// one render, and the gallery's own markup is piece-gallery.test.tsx's. Add to bag is a stub: its
// states are add-to-bag.test.tsx's. The old cases read a variant's state from the cached answer;
// here the buy row reads the variant's state at this request, from the availability route (ADR
// 0076, ADR 0137), so a case with no row gives that state, and a read that failed keeps the row
// (ADR 0114). A reserved piece keeps its row turned off, as in the old store. "What buyers said"
// waits for slice 75. Its case of the phone bar's place while the buy block streams is left out
// while the page blocks.

// Each icon is a plain, empty svg, so a case reads what stands around it.
vi.mock("lucide-react", async (importOriginal) => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  const icons = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(Object.keys(icons).map((name) => [name, icon]))
})
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404")
  },
}))
// getImageProps reads the build's image settings, which a test doesn't have: a stand-in hands back
// what it was asked for, as photograph.test.tsx's does.
vi.mock("next/image", () => ({
  getImageProps: (asked: Record<string, unknown>) => ({ props: asked }),
}))
vi.mock("next/link", () => ({
  // No press is on its way in a render: the option's pending leaf draws nothing.
  useLinkStatus: () => ({ pending: false }),
  default: ({
    href,
    children,
    scroll,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string | { pathname?: string; query?: Record<string, string> }
    scroll?: boolean
  }) => {
    const target =
      typeof href === "string"
        ? href
        : `${href.pathname ?? ""}${href.query ? `?${new URLSearchParams(href.query)}` : ""}`
    // Next's own prop, shown as a data attribute so a case can read that the page keeps its place.
    return (
      <a href={target} data-scroll={scroll === false ? "kept" : undefined} {...rest}>
        {children}
      </a>
    )
  },
}))
vi.mock("@/lib/env", () => ({
  env: () => ({ public: { siteUrl: "https://artisankatha.test" } }),
}))
vi.mock("@/lib/data/bag", () => ({ readBag: vi.fn() }))
vi.mock("@/lib/data/storefront", () => ({ readPauseNotice: vi.fn(async () => null) }))
vi.mock("@/lib/content", () => ({ readCraftContent: vi.fn() }))
vi.mock("@/lib/data/availability", () => ({ readViewerAvailability: vi.fn() }))
vi.mock("@/lib/data/pieces", () => ({
  readCraftCount: vi.fn(),
  readPiece: vi.fn(),
  readProduct: vi.fn(),
  storeToday: () => "2026-12-14",
}))
// The gallery's island and the lightbox are client parts the static renderer draws whole: they
// stay real, as in piece-gallery.test.tsx. Add to bag and the delivery check are stubs that show
// what the page gave them: their states are their own tests' and the browser tests'.
vi.mock("@/components/commerce/add-to-bag", () => ({
  AddToBag: ({
    handle,
    variantId,
    holdsAll,
    choice,
    oneAtATime,
    barLine,
    terms,
  }: ComponentProps<typeof AddToBag>) => (
    <div
      data-add-to-bag={`${handle}/${variantId}`}
      data-in-bag={String(holdsAll)}
      data-quantity={choice ? `${choice.max}: ${choice.note} / ${choice.limit}` : "none"}
      data-one-at-a-time={String(oneAtATime)}
      data-bar-line={barLine ? `${barLine.tone}: ${barLine.text}` : "none"}
      data-terms={`${terms.tone}: ${terms.text}`}
    />
  ),
}))
vi.mock("@/components/piece/delivery-check", () => ({
  DeliveryCheck: ({ variantId }: { variantId: string }) => <div data-delivery-check={variantId} />,
}))

const read = vi.mocked(readProduct)
const stock = vi.mocked(readViewerAvailability)
const bag = vi.mocked(readBag)
const content = vi.mocked(readCraftContent)
const craftCount = vi.mocked(readCraftCount)

const craftContent = (over: Partial<CraftContentDTO> = {}): CraftContentDTO => ({
  hero: null,
  summary: "Embroidery in simple running stitches.",
  sources: [{ title: "A book" }],
  last_updated: "2026-10-21",
  body: "It is a household craft.",
  ...over,
})

/**
 * What the phone's buy bar holds inside its measure (ADR 0080), with or without its line, or null
 * when the page draws none. Add to bag is a stub here, so only the reserved row's bar shows.
 */
const barOf = (markup: string): string | null =>
  /<div data-buy-bar="piece(?:-line)?"[^>]*><div class="max-w-measure">([\s\S]*?)<\/div><\/div>/.exec(
    markup
  )?.[1] ?? null

const render = async (handle = "kantha-stole", search: Record<string, string> = {}) =>
  renderToStaticMarkup(
    await PiecePage({ params: Promise.resolve({ handle }), searchParams: Promise.resolve(search) })
  )

// The seed's two-variant saree: "Not included" in stock, "Included" sold out.
const notIncluded = variant({
  id: "variant_ni",
  title: "Not included",
  sku: "KANTHA-SAR-017",
  price_paise: paise(330000),
  options: [{ title: "Blouse piece", value: "Not included" }],
  available_quantity: 3,
})
const included = variant({
  id: "variant_in",
  title: "Included",
  sku: "KANTHA-SAR-018",
  price_paise: paise(380000),
  options: [{ title: "Blouse piece", value: "Included" }],
  availability: "sold_out",
  available_quantity: 0,
})
const saree = product({
  product: { handle: "yellow-floral-stripe-saree", title: "Yellow Floral Stripe Saree" },
  variants: [notIncluded, included],
  facts: {
    stock_nature: "small_batch",
    whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: [] },
  },
})

const sold = product({
  variants: [variant({ availability: "sold_out", available_quantity: 0 })],
  similar: [card({ handle: "a" }), card({ handle: "b" }), card({ handle: "c" })],
})

/** The stall's count at this request, which says the piece has sold. */
const none: LiveStock = new Map([["variant_1", { state: "sold_out", available_quantity: 0 }]])

/** The craft passage: the page's one section that links to its craft to read about it. */
const passageOf = (markup: string): string => {
  const sections = markup.match(/<section aria-label="About .*?<\/section>/g) ?? []
  const passage = sections.find((section) => section.includes(">Read about "))
  if (!passage) throw new Error("the page has no craft passage")
  return passage
}

const twoPhotographs = [
  productImage(),
  productImage({ id: "img_2", url: "https://media.localhost/two.webp", shot_type: "detail" }),
]

beforeEach(() => {
  read.mockReset()
  stock.mockReset()
  stock.mockResolvedValue(new Map())
  bag.mockReset()
  bag.mockResolvedValue(null)
  content.mockReset()
  content.mockResolvedValue(craftContent())
  craftCount.mockReset()
  craftCount.mockResolvedValue(null)
})

describe("a piece's page", () => {
  it("renders the breadcrumb, the aside over the title, the provenance line, the price with its GST note and the structured data", async () => {
    read.mockResolvedValue(product())
    const markup = await render()
    expect(markup).toContain('href="/shop"')
    // The trail ends at the piece's category, since the h1 names the piece: no current item.
    expect(markup).toContain('href="/shop/textiles"')
    expect(markup).not.toContain('aria-current="page"')
    // The page's one chalk aside stands over the title.
    expect(markup).toMatch(
      /<p lang="hi-Latn"[^>]*>Achha chunaav!<\/p><h1 class="[^"]*\btext-h1\b[^"]*">Kantha stole in indigo<\/h1>/
    )
    expect(markup.match(/lang="hi-Latn"/g)).toHaveLength(1)
    // The craft links, the place is plain, and no second sentence follows.
    expect(markup).toMatch(
      /<a[^>]*href="\/crafts\/kantha"[^>]*>Kantha<\/a>, a craft of Birbhum, West Bengal\.<\/p>/
    )
    expect(markup).toMatch(
      /<span class="[^"]*\btext-price\b[^"]*">₹5,190<\/span> <span[^>]*>incl\. GST<\/span>/
    )
    expect(markup).toContain('<script type="application/ld+json">')
    expect(markup).toContain('"sku":"KANTHA-STL-001"')
  })

  it("opens as for any visitor once the session is over, whose bag Medusa refuses", async () => {
    read.mockResolvedValue(saree)
    const page = await render()
    bag.mockRejectedValueOnce(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await render()).toBe(page)
    bag.mockRejectedValueOnce(new TypeError("fetch failed"))
    await expect(render()).rejects.toThrow("fetch failed")
  })

  it("says a piece is from its village or cluster when the operator named one", async () => {
    read.mockResolvedValue(product({ facts: { cluster: "Nanoor" } }))
    const markup = await render()
    expect(markup).toContain("</a> from Nanoor, Birbhum, West Bengal.</p>")
    expect(markup).not.toContain("a craft of")
  })

  it("captions a one-of-a-kind piece's gallery by shot role, the first photograph of an assorted design with the disclosure, and fetches only the first eagerly", async () => {
    read.mockResolvedValue(
      product({
        product: { images: twoPhotographs },
        facts: {
          is_assorted: true,
          assorted_note: "One fan, design chosen by us; the photographs show the range",
          whats_included: { items: [{ quantity: 1, item: "hand fan" }], excludes: [] },
        },
      })
    )
    const markup = await render()
    expect(markup).toContain('aria-label="Photos"')
    expect(markup).toContain(
      '<span class="[grid-area:1/1]">This photo shows the full set. We choose the one you get. <span'
    )
    expect(markup).toContain('aria-label="Up close. Photo 2 of 2"')
    // Each photograph described by its note's alt text.
    expect(markup).toContain(
      'alt="The stole laid flat, rows of red running stitch across undyed tussar"'
    )
    // One photograph at high priority, every other image lazy: the second photograph and both
    // thumbnail sets.
    const images = markup.match(/<img[^>]*>/g) ?? []
    expect(images.filter((image) => /fetchPriority="high"/.test(image))).toHaveLength(1)
    // The assorted note stands beside the price; what's included is a fact.
    expect(markup).toMatch(
      /incl\. GST<\/span><\/p><p[^>]*>One fan, design chosen by us; the photographs show the range\.<\/p>/
    )
    expect(markup).toMatch(/<dt[^>]*>What&#x27;s included<\/dt><dd[^>]*>One hand fan\.<\/dd>/)
  })

  it("captions a small batch's gallery as the batch's, under the camera, each thumbnail still named by its shot", async () => {
    read.mockResolvedValue(
      product({ product: { images: twoPhotographs }, facts: { stock_nature: "small_batch" } })
    )
    const markup = await render()
    expect(markup).toMatch(
      /<figcaption[^>]*><svg[^>]*><\/svg><span class="grid"><span class="\[grid-area:1\/1\]">These photos show the batch\. Yours is one of its near-identical pieces\. <span role="status"/
    )
    expect(markup).toContain('aria-label="Up close. Photo 2 of 2"')
  })

  it("writes the exclusion line through the describer", async () => {
    read.mockResolvedValue(
      product({
        facts: {
          whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: ["blouse piece"] },
        },
      })
    )
    expect(await render()).toMatch(
      /<dt[^>]*>What&#x27;s included<\/dt><dd[^>]*>One saree\. Blouse piece not included\.<\/dd>/
    )
  })

  // The store's own case for the old one, which read the old store's buy block.
  it("follows ?variant= for the price, the buy row and the delivery check", async () => {
    read.mockResolvedValue(saree)
    // The stall's count at this request: the buy row reads it, never the cached answer alone.
    stock.mockResolvedValue(
      new Map([
        ["variant_ni", { state: "in_stock", available_quantity: 3 }],
        ["variant_in", { state: "sold_out", available_quantity: 0 }],
      ])
    )
    const chosen = await render("yellow-floral-stripe-saree", { variant: "variant_in" })
    expect(chosen).toContain(">₹3,800<")
    // The sold-out variant shows no buy row, and nothing to check.
    expect(chosen).not.toContain("data-add-to-bag")
    expect(chosen).not.toContain("data-delivery-check")
    const unchosen = await render("yellow-floral-stripe-saree")
    expect(unchosen).toContain(">₹3,300<")
    expect(unchosen).toContain('data-add-to-bag="yellow-floral-stripe-saree/variant_ni"')
    expect(unchosen).toContain('data-delivery-check="variant_ni"')
  })

  it("starts the stock line's small text with the words of the store's own stock nature", async () => {
    read.mockResolvedValue(
      product({
        variants: [variant({ available_quantity: 3 })],
        facts: { stock_nature: "small_batch", stock_nature_words: "Seasonal batch" },
      })
    )
    expect(await render()).toMatch(
      />3 left in this batch<\/span><span class="text-small text-dust">Seasonal batch\.<\/span>/
    )
  })

  it("tells About this piece in the description, the colour note and the facts, then delivery and returns and the seller details", async () => {
    read.mockResolvedValue(
      product({
        facts: {
          materials: ["cotton"],
          making_method: "Hand embroidered",
          care_text: "Dry clean only.",
        },
      })
    )
    const markup = await render()
    expect(markup).toMatch(/<h2 id="about-heading" class="text-h3">About this piece<\/h2>/)
    expect(markup).toContain("An indigo stole quilted with rows of running stitch.")
    expect(markup).toContain("Photographed in daylight against a grey card.")
    expect(markup).toMatch(/<dt[^>]*>Material<\/dt><dd[^>]*>Cotton<\/dd>/)
    expect(markup).toMatch(/<dt[^>]*>Making method<\/dt><dd[^>]*>Hand embroidered<\/dd>/)
    expect(markup).toMatch(/<dt[^>]*>Length<\/dt><dd[^>]*>200 cm<\/dd>/)
    // What's included and the care are prose: under their term, in Small 400 (ADR 0114).
    expect(markup).toMatch(
      /<dt[^>]*>Care<\/dt><dd class="[^"]*\bbasis-full font-normal\b[^"]*">Dry clean only\.<\/dd>/
    )
    // Two closed rows follow it, the delivery terms and the seller details.
    expect(
      markup.match(/<summary[^>]*>[\s\S]*?<\/summary>/g)?.map((row) => row.replace(/<[^>]+>/g, ""))
    ).toEqual(["Delivery and returns", "Seller details"])
    expect(markup).not.toContain("<details open")
    expect(markup).toContain("Return it within 7 days of delivery and we&#x27;ll pick it up free.")
    expect(markup).toContain("You can cancel until your order is packed. Contact us to cancel")
    // The seller's rows: who packs it, the MRP in the Rules' own words, and the grievance officer,
    // whose name leads to the policy.
    expect(markup).toContain("<p>Packed and marketed by SPECTRA, ")
    expect(markup).toMatch(
      /<dt[^>]*>MRP<\/dt><dd[^>]*><span class="[^"]*">₹5,190<\/span> inclusive of all taxes<\/dd>/
    )
    expect(markup).toMatch(/<a[^>]*href="\/policies\/grievance"[^>]*>/)
    expect(markup).toMatch(/<dt[^>]*>Piece code<\/dt><dd[^>]*>KANTHA-STL-001<\/dd>/)
    expect(markup).toMatch(/<dt[^>]*>Net quantity<\/dt><dd[^>]*>1 piece<\/dd>/)
  })

  it("asks how to care for a piece whose care the operator hasn't written, in the care row", async () => {
    read.mockResolvedValue(product())
    expect(await render()).toMatch(
      /<dt[^>]*>Care<\/dt><dd[^>]*><a href="https:\/\/wa\.me\/[^"]*">Ask us how to care for this piece<\/a><\/dd>/
    )
  })

  it("closes the page's columns with the craft passage: its name, the summary, the way to read about it and its count, before the similar pieces", async () => {
    read.mockResolvedValue(product({ similar: sold.similar }))
    craftCount.mockResolvedValue(14)
    const markup = await render()
    expect(content).toHaveBeenCalledWith("kantha")
    expect(craftCount).toHaveBeenCalledWith("kantha")
    const passage = passageOf(markup)
    expect(passage).toMatch(/^<section aria-label="About Kantha"/)
    // The English name alone: the native name is the craft page's.
    expect(passage).toContain('<h2 class="text-h2">Kantha</h2>')
    expect(passage).not.toContain('lang="bn"')
    expect(passage).toContain("Embroidery in simple running stitches.")
    // The line under the piece's name gives the place, so the passage names none.
    expect(passage).not.toContain("Birbhum")
    expect(passage).toMatch(/<a[^>]*href="\/crafts\/kantha"[^>]*>Read about Kantha<svg/)
    expect(passage).toContain(">14 pieces in the stall</p>")
    // A piece's photograph never stands for the craft: no content file names one, so the words
    // stand alone.
    expect(passage).not.toContain("<img")
    expect(markup.match(/Read about Kantha/g)).toHaveLength(1)
    const at = markup.indexOf(passage)
    expect(markup.indexOf("About this piece")).toBeLessThan(at)
    expect(at).toBeLessThan(markup.indexOf(">Similar pieces</h2>"))
  })

  it("shows the craft's own photograph from its content file, with the credit its licence requires, and no count when the stall cannot be read", async () => {
    read.mockResolvedValue(product())
    content.mockResolvedValue(
      craftContent({
        hero: {
          url: "https://media.localhost/kantha-making.webp",
          alt: "Running stitch worked across layered cloth",
          credit: "Photo: Amit Sen, Wikimedia Commons",
          requires_attribution: true,
        },
      })
    )
    const passage = passageOf(await render())
    expect(passage).toMatch(
      /<img src="https:\/\/media\.localhost\/kantha-making\.webp" alt="Running stitch worked across layered cloth"[^>]*loading="lazy"/
    )
    expect(passage).toContain(">Photo: Amit Sen, Wikimedia Commons</figcaption>")
    expect(passage).not.toContain("in the stall")
  })

  it("has no passage for a craft with no content file, whose own page answers not found", async () => {
    read.mockResolvedValue(product({ craft: { handle: "pattachitra", name: "Pattachitra" } }))
    content.mockResolvedValue(null)
    const markup = await render()
    expect(markup).not.toContain("About Pattachitra")
    expect(markup).not.toContain("Read about")
  })

  it("shows similar pieces from one, after the record, each card with every line, and no section with none", async () => {
    read.mockResolvedValue(product({ similar: sold.similar }))
    const three = await render()
    expect(three).toMatch(/<h2 id="similar-heading"[^>]*>Similar pieces<\/h2>/)
    expect(three.indexOf("About this piece")).toBeLessThan(three.indexOf("Similar pieces"))
    // Pieces of other crafts and days, so every card keeps its first line: its badge, then its
    // craft and district.
    const similar = three.slice(three.indexOf(">Similar pieces</h2>"))
    expect(similar.match(/>One of a kind<\/span><span[^>]*>Kantha, Birbhum<\/span>/g)).toHaveLength(
      3
    )
    read.mockResolvedValue(product({ similar: sold.similar.slice(0, 1) }))
    const one = await render()
    expect(one.slice(one.indexOf(">Similar pieces</h2>")).match(/<article\b/g)).toHaveLength(1)
    read.mockResolvedValue(product({ similar: [] }))
    expect(await render()).not.toContain("Similar pieces")
  })

  it("leads a sold piece's page with its found-a-home line over the muted price, then the note, its record and the similar pieces, with no buy block and no craft passage", async () => {
    read.mockResolvedValue(sold)
    stock.mockResolvedValue(none)
    craftCount.mockResolvedValue(14)
    const markup = await render()
    // The page's order.
    const at = [
      ">Kantha stole in indigo</h1>",
      ", a craft of Birbhum, West Bengal.</p>",
      ">This piece has found a home</span>",
      ">₹5,190</span>",
      ">14 other Kantha pieces are still in the stall.</p>",
      ">About this piece<",
      ">Similar pieces</h2>",
    ].map((text) => markup.indexOf(text))
    expect(at).not.toContain(-1)
    expect(at).toEqual(at.toSorted((a, b) => a - b))
    // Nothing outranks it: the price at the line's size, muted, still saying it includes GST, and no
    // aside praising a choice nobody can make.
    expect(markup).toMatch(
      /<span class="[^"]*\bfont-bold\b[^"]*\btext-dust\b[^"]*">₹5,190<\/span> <span[^>]*>incl\. GST<\/span>/
    )
    expect(markup).not.toContain("text-price")
    expect(markup).not.toContain("Achha chunaav!")
    // The note leads on to more of the craft.
    expect(markup).toMatch(/<a[^>]*href="\/crafts\/kantha"[^>]*>See more Kantha<svg/)
    // Nothing to buy, and no craft passage: its content is not read.
    expect(markup).not.toContain("data-add-to-bag")
    expect(markup).not.toContain("data-delivery-check")
    expect(markup).not.toContain("Read about")
    expect(content).not.toHaveBeenCalled()
  })

  it("leaves a sold piece's note out while the stall cannot be read, and when the craft has nothing else for sale", async () => {
    read.mockResolvedValue(sold)
    stock.mockResolvedValue(none)
    for (const count of [null, 0]) {
      craftCount.mockResolvedValue(count)
      const markup = await render()
      expect(markup).toContain(">This piece has found a home</span>")
      expect(markup).not.toContain("still in the stall")
      expect(markup).not.toContain("See more")
    }
  })

  it("says a sold batch is sold out", async () => {
    read.mockResolvedValue(product({ ...sold, facts: { stock_nature: "small_batch" } }))
    expect(await render()).toMatch(
      /<p id="stock-line" class="[^"]*\btext-kajal\b[^"]*"><span aria-hidden="true" class="[^"]*\bborder-kajal\b[^"]*"><\/span><span class="font-bold">Sold out<\/span><\/p>/
    )
  })

  it("answers not found for a handle the backend does not serve", async () => {
    read.mockResolvedValue(null)
    await expect(render("no-such-piece")).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404")
  })
})

// The old BuyBlock cases: the store's buy column is part of the page, so they read its render.
describe("the buy column", () => {
  it("reads every variant's live state, marks the sold-out option disabled with its reason, and follows the selected one", async () => {
    read.mockResolvedValue(saree)
    stock.mockResolvedValue(
      new Map([
        ["variant_ni", { state: "in_stock", available_quantity: 3 }],
        ["variant_in", { state: "sold_out", available_quantity: 0 }],
      ])
    )
    const markup = await render("yellow-floral-stripe-saree")
    // Every variant in one read, as the viewer sees them.
    expect(stock).toHaveBeenCalledWith(["variant_ni", "variant_in"])
    expect(markup).toMatch(
      /<a href="\/products\/yellow-floral-stripe-saree\?variant=variant_ni" data-scroll="kept" aria-current="true"[^>]*><svg[^>]*><\/svg>Not included<span aria-hidden="true" class="hidden"><\/span><\/a>/
    )
    expect(markup).toMatch(
      /<button type="button" aria-disabled="true"[^>]*>Included \(sold out\)<\/button>/
    )
    // The stock line: the rani last-few dot, then the count in digits in 700.
    expect(markup).toMatch(
      /<p id="stock-line"[^>]*><span aria-hidden="true" class="[^"]*\bbg-rani\b[^"]*"><\/span><span class="font-bold">3 left in this batch<\/span><\/p>/
    )
    expect(markup).toMatch(/<svg[^>]*><\/svg><span>Ready to ship. Leaves within 2 days.<\/span>/)
    expect(markup).toContain(
      '<div data-add-to-bag="yellow-floral-stripe-saree/variant_ni" data-in-bag="false" data-quantity="3: null / No more available"'
    )
    expect(markup).toContain(
      'data-terms="muted: Cash on delivery available. Return it within 7 days of delivery and we&#x27;ll pick it up free."'
    )
    expect(markup).toContain('data-delivery-check="variant_ni"')
  })

  // The store's own case: a choice keeps the page's place and says the new price and option.
  it("keeps the page's place on a choice, and says the price and the option chosen in a status", async () => {
    read.mockResolvedValue(saree)
    stock.mockResolvedValue(
      new Map([
        ["variant_ni", { state: "in_stock", available_quantity: 3 }],
        ["variant_in", { state: "in_stock", available_quantity: 2 }],
      ])
    )
    const markup = await render("yellow-floral-stripe-saree", { variant: "variant_ni" })
    expect(markup).toMatch(/<a href="[^"]*variant=variant_in" data-scroll="kept"/)
    expect(markup).toContain(
      '<p role="status" class="sr-only">₹3,300. Blouse piece: Not included.</p>'
    )
    read.mockResolvedValue(product())
    expect(await render()).not.toContain('role="status" class="sr-only">₹')
  })

  it("names the chosen option over the phone bar's Add to bag", async () => {
    read.mockResolvedValue(saree)
    expect(await render("yellow-floral-stripe-saree")).toContain(
      'data-bar-line="muted: Blouse piece: Not included"'
    )
  })

  it("gives a one-variant piece's bar its button alone", async () => {
    read.mockResolvedValue(product({ facts: { stock_nature: "small_batch" } }))
    expect(await render()).toContain('data-bar-line="none"')
  })

  it("shows the sold-out variant's own state when it is the one selected, with no buy row and no bar", async () => {
    read.mockResolvedValue(saree)
    stock.mockResolvedValue(new Map([["variant_in", { state: "sold_out", available_quantity: 0 }]]))
    const markup = await render("yellow-floral-stripe-saree", { variant: "variant_in" })
    expect(markup).toMatch(
      /aria-current="true"[^>]*><svg[^>]*><\/svg>Included \(sold out\)<span aria-hidden="true" class="hidden"><\/span><\/a>/
    )
    expect(markup).toMatch(
      /<span aria-hidden="true" class="[^"]*\bborder-kajal\b[^"]*"><\/span><span class="font-bold">Sold out<\/span>/
    )
    expect(markup).not.toContain("data-add-to-bag")
    expect(markup).not.toContain("data-delivery-check")
  })

  it("writes a one-of-a-kind piece and a made-to-order piece as the facts they are", async () => {
    read.mockResolvedValue(product())
    expect(await render()).toMatch(
      /<span class="font-bold">One of a kind\.<\/span><span class="text-small text-dust">The piece in the photos is the one you get\.<\/span>/
    )
    read.mockResolvedValue(
      product({
        variants: [variant({ availability: "made_to_order", available_quantity: 3 })],
        facts: {
          stock_nature: "made_to_order",
          dispatch_days_min: 21,
          dispatch_days_max: 28,
          cod_eligible: false,
          returnable: false,
        },
      })
    )
    const markup = await render()
    expect(markup).not.toContain('id="stock-line"')
    expect(markup).toContain("<span>Made after you order. Leaves in 21 to 28 days.</span>")
    // One at a time: the quantity stated, with no choice.
    expect(markup).toContain('data-quantity="none" data-one-at-a-time="true"')
    expect(markup).toContain('data-terms="ink: Made to order: no returns, no cash on delivery."')
    // The bar names the terms over its button, in ink as the service line does.
    expect(markup).toContain('data-bar-line="ink: Made to order: no returns, no cash on delivery."')
  })

  it("says a sold one-of-a-kind piece has found a home under the house, with no buy row", async () => {
    read.mockResolvedValue(sold)
    stock.mockResolvedValue(new Map([["variant_1", { state: "sold_out", available_quantity: 0 }]]))
    const markup = await render()
    expect(markup).toMatch(
      /<p id="stock-line"[^>]*><svg[^>]*><\/svg><span class="font-bold">This piece has found a home<\/span><\/p>/
    )
    expect(markup).not.toContain("data-add-to-bag")
    expect(markup).not.toContain("data-delivery-check")
  })

  // The old case, in this store's markup: the bar's button sits in the bar's own measure (ADR
  // 0080), the stock line ends with when the stall was asked, and Check again keeps the page's
  // place (ADR 0137).
  it("prefers the live state: a reserved piece says why under the clock and disables its button and its bar with that reason", async () => {
    read.mockResolvedValue(product({ facts: { stock_nature: "small_batch" } }))
    stock.mockResolvedValue(
      new Map([["variant_1", { state: "temporarily_reserved", available_quantity: 0 }]])
    )
    // The page is drawn at 2:34 pm in India, a moment after the read.
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-18T09:04:00.000Z"))
    const markup = await render()
    vi.useRealTimers()
    expect(markup).toMatch(
      /<p id="stock-line"[^>]*><svg[^>]*><\/svg><span class="font-bold">Temporarily reserved<\/span><span class="text-small text-dust">Someone is paying for the last one right now\. If their payment doesn&#x27;t go through, it&#x27;s back within 10 minutes\. Checked at 2:34 pm\.<\/span><\/p>/
    )
    expect(markup).toMatch(
      /<button type="button" aria-disabled="true" aria-describedby="stock-line"[^>]*><svg[^>]*><\/svg>Add to bag<\/button>/
    )
    expect(markup).not.toContain("data-add-to-bag")
    expect(barOf(markup)).toMatch(
      /<button type="button" aria-disabled="true" aria-describedby="stock-line"[^>]*>Temporarily reserved<\/button>/
    )
    // The reserved bar is the button alone, for an option piece too.
    read.mockResolvedValue(saree)
    stock.mockResolvedValue(
      new Map([["variant_ni", { state: "temporarily_reserved", available_quantity: 0 }]])
    )
    expect(barOf(await render("yellow-floral-stripe-saree"))).toMatch(
      /^<button type="button" aria-disabled="true" aria-describedby="stock-line"[^>]*>Temporarily reserved<\/button>$/
    )
    // "It comes back here": a link to the page itself reads the stock again,
    // outside the stock line the buttons point at.
    expect(markup).toMatch(
      /<\/p><a href="\/products\/kantha-stole" data-scroll="kept"[^>]*>Check again<\/a>/
    )
    expect(markup).not.toMatch(/id="stock-line"[^>]*>(?:(?!<\/p>)[\s\S])*Check again/)
  })

  // The store's own case: what the old buy block kept beside the turned-off row.
  it("keeps a reserved piece's terms and delivery check, opens Check again on its variant, and is no sold piece", async () => {
    read.mockResolvedValue(saree)
    stock.mockResolvedValue(
      new Map([
        ["variant_ni", { state: "temporarily_reserved", available_quantity: 0 }],
        ["variant_in", { state: "sold_out", available_quantity: 0 }],
      ])
    )
    const markup = await render("yellow-floral-stripe-saree", { variant: "variant_ni" })
    expect(markup).toMatch(
      /<a href="\/products\/yellow-floral-stripe-saree\?variant=variant_ni"[^>]*>Check again<\/a>/
    )
    expect(markup).toMatch(/<svg[^>]*><\/svg><span>Ready to ship. Leaves within 2 days.<\/span>/)
    expect(markup).toContain(
      "Cash on delivery available. Return it within 7 days of delivery and we&#x27;ll pick it up free."
    )
    expect(markup).toContain('data-delivery-check="variant_ni"')
    expect(markup).not.toContain("has found a home")
    expect(markup).not.toContain("still in the stall")
    // A held value of a piece with options says why it can't be chosen.
    stock.mockResolvedValue(
      new Map([
        ["variant_ni", { state: "in_stock", available_quantity: 3 }],
        ["variant_in", { state: "temporarily_reserved", available_quantity: 0 }],
      ])
    )
    expect(await render("yellow-floral-stripe-saree")).toMatch(
      /<button type="button" aria-disabled="true"[^>]*>Included \(temporarily reserved\)<\/button>/
    )
  })

  it("asks for the variants as soon as the piece names them, beside the bag's read", async () => {
    read.mockResolvedValue(saree)
    let answer: (bag: Bag | null) => void = () => {}
    bag.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const drawn = render("yellow-floral-stripe-saree")
    await vi.waitFor(() => expect(stock).toHaveBeenCalledWith(["variant_ni", "variant_in"]))
    answer(null)
    expect(await drawn).toContain('data-add-to-bag="yellow-floral-stripe-saree/variant_ni"')
  })

  it("turns the buy row to View bag once the shopper's bag holds every piece that can be bought now", async () => {
    read.mockResolvedValue(product())
    stock.mockResolvedValue(new Map([["variant_1", { state: "in_stock", available_quantity: 1 }]]))
    const holding: Bag = {
      id: "cart_1",
      lines: [
        {
          id: "line_1",
          variantId: "variant_1",
          handle: "kantha-stole",
          title: "Kantha stole in indigo",
          quantity: 1,
          unitPrice: paise(519000),
          total: paise(519000),
        },
      ],
      count: 1,
      subtotal: paise(519000),
    }
    bag.mockResolvedValue(holding)
    expect(await render()).toContain('data-in-bag="true"')
  })

  it("offers a quantity only while more than one piece can be added, capped at what is available less what the bag holds", async () => {
    read.mockResolvedValue(product({ facts: { stock_nature: "small_batch" } }))
    stock.mockResolvedValue(new Map([["variant_1", { state: "in_stock", available_quantity: 4 }]]))
    expect(await render()).toContain('data-quantity="4: null / No more available"')
    stock.mockResolvedValue(new Map([["variant_1", { state: "in_stock", available_quantity: 1 }]]))
    expect(await render()).toContain('data-quantity="none"')
  })

  it("keeps the buy row when the stall's count couldn't be read, though the cache had the piece sold", async () => {
    read.mockResolvedValue(sold)
    const markup = await render()
    expect(markup).toContain("This piece has found a home")
    expect(markup).toContain('data-add-to-bag="kantha-stole/variant_1"')
  })

  it("keeps the buy row at Add to bag, with every piece on sale to choose from, when the bag reads as none", async () => {
    read.mockResolvedValue(product({ facts: { stock_nature: "small_batch" } }))
    stock.mockResolvedValue(new Map([["variant_1", { state: "in_stock", available_quantity: 3 }]]))
    const markup = await render()
    expect(markup).toContain('data-in-bag="false" data-quantity="3: null / No more available"')
    expect(markup).toContain('data-delivery-check="variant_1"')
  })
})
