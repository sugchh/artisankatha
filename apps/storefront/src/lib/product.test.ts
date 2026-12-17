import { paise, type AvailabilityState, type CatalogProductDTO } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { kantha, product, productImage, variant } from "@/lib/catalogue.fixtures"
import { stockLine, type LiveAvailability, type LiveStock } from "@/lib/piece"

import {
  ASSORTED_CAPTION,
  BATCH_CAPTION,
  FACTS_MAX_ROWS,
  aboutRows,
  buyBarLine,
  closedReason,
  dispatchLine,
  factRows,
  galleryPhotos,
  liveStateOf,
  liveVariants,
  madeToOrderTag,
  optionGroups,
  policySentences,
  provenance,
  selectVariant,
  serviceLine,
  soldNote,
  variantStockLine,
} from "./product"

// The old store's lib/product.test.ts: a piece's page's rules, one fixture for each rule. The
// option picker over the two-variant saree with one value sold out, the stock and dispatch lines
// for each state, the made-to-order lines, "This piece has found a home", the assorted caption,
// the facts list and the policy sentences (ADR 0114). A variant's state now is the availability
// route's, read at each request (ADR 0137), so its cases give that state; the route works it out
// from the stock nature, so the old case of a made-to-order state from a count is the backend's
// now. Its old availabilityLines is two rules here, the stock line (lib/piece.ts, which the bag
// reads too, and variantStockLine for a reserved piece) and the dispatch line. A case waits for
// the returns window from the business record (slice 46).
// A piece records no confidence in its place (ADR 0112), so its line reads the village or cluster:
// named, the piece is from there.

const live = (entries: [string, LiveAvailability][]): LiveStock => new Map(entries)

/** A variant as liveVariants gives it: its state and count now. */
const variantNow = (availability: AvailabilityState, available_quantity: number | null) => ({
  availability,
  available_quantity,
})

/** A variant's state and count as the availability route answers them. */
const at = (state: AvailabilityState, available_quantity: number | null): LiveAvailability => ({
  state,
  available_quantity,
})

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
  variants: [notIncluded, included],
  facts: {
    stock_nature: "small_batch",
    whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: [] },
  },
})

const facts = (over: Partial<CatalogProductDTO["facts"]> = {}) => product({ facts: over }).facts

describe("selectVariant", () => {
  it("is the variant ?variant= names, when the piece has it", () => {
    expect(selectVariant(saree.variants, "variant_in")).toBe(included)
    expect(selectVariant(saree.variants, ["variant_in", "variant_ni"])).toBe(included)
  })

  it("is the first variant not sold out when the URL names none, or one the piece lacks", () => {
    expect(selectVariant([included, notIncluded], undefined)).toBe(notIncluded)
    expect(selectVariant(saree.variants, "variant_of_another_piece")).toBe(notIncluded)
  })

  it("is the first variant when every variant is sold out: the page still opens", () => {
    const sold = variant({ availability: "sold_out", available_quantity: 0 })
    expect(selectVariant([sold], undefined)).toBe(sold)
  })

  it("throws for a piece with no variant, which the publish gate never shows", () => {
    expect(() => selectVariant([], undefined)).toThrow()
  })
})

describe("liveStateOf", () => {
  it("prefers the state read at this request to the cached answer's", () => {
    expect(liveStateOf(notIncluded, live([["variant_ni", at("sold_out", 0)]]))).toEqual({
      state: "sold_out",
      available: 0,
    })
    expect(liveStateOf(notIncluded, live([]))).toEqual({ state: "in_stock", available: 3 })
    // Other shoppers' holds take the last one: the route says so, with none left for the viewer.
    expect(liveStateOf(notIncluded, live([["variant_ni", at("temporarily_reserved", 0)]]))).toEqual(
      { state: "temporarily_reserved", available: 0 }
    )
  })
})

describe("liveVariants", () => {
  it("states each variant as it stands now, so the page chooses one that can still be bought", () => {
    // The cache had "Not included" in stock; the stall has none of it now, and three of "Included".
    const now = liveVariants(
      saree,
      live([
        ["variant_ni", at("sold_out", 0)],
        ["variant_in", at("in_stock", 3)],
      ])
    )
    expect(now.map((variant) => [variant.availability, variant.available_quantity])).toEqual([
      ["sold_out", 0],
      ["in_stock", 3],
    ])
    expect(selectVariant(now, undefined).id).toBe("variant_in")
    // A read that failed reads as the cached answer.
    expect(liveVariants(saree, live([]))).toEqual(saree.variants)
  })
})

describe("optionGroups", () => {
  it("offers no picker for a piece of one variant", () => {
    const only = product()
    expect(optionGroups(only.variants, only.variants[0]!, live([]))).toEqual([])
  })

  it("lists each option's values, the selected one marked and a sold-out one disabled with its reason", () => {
    expect(optionGroups(saree.variants, notIncluded, live([]))).toEqual([
      {
        title: "Blouse piece",
        choices: [
          { value: "Not included", variant_id: "variant_ni", selected: true, reason: null },
          { value: "Included", variant_id: "variant_in", selected: false, reason: "Sold out" },
        ],
      },
    ])
  })

  it("reads the live state, so a value the cache had in stock is disabled once it is reserved", () => {
    const groups = optionGroups(
      saree.variants,
      included,
      live([["variant_ni", { state: "temporarily_reserved", available_quantity: 0 }]])
    )
    expect(groups[0]?.choices).toEqual([
      {
        value: "Not included",
        variant_id: "variant_ni",
        selected: false,
        reason: "Temporarily reserved",
      },
      { value: "Included", variant_id: "variant_in", selected: true, reason: "Sold out" },
    ])
  })

  it("reads the live count, so a value the cache had in stock is disabled once it has sold", () => {
    const groups = optionGroups(saree.variants, included, live([["variant_ni", at("sold_out", 0)]]))
    expect(groups[0]?.choices.map((choice) => choice.reason)).toEqual(["Sold out", "Sold out"])
  })

  it("disables a combination the piece does not come in", () => {
    const small = variant({
      id: "v_s_red",
      options: [
        { title: "Size", value: "Small" },
        { title: "Colour", value: "Red" },
      ],
    })
    const largeBlue = variant({
      id: "v_l_blue",
      options: [
        { title: "Size", value: "Large" },
        { title: "Colour", value: "Blue" },
      ],
    })
    const [size, colour] = optionGroups([small, largeBlue], small, live([]))
    expect(size?.choices).toEqual([
      { value: "Small", variant_id: "v_s_red", selected: true, reason: null },
      { value: "Large", variant_id: null, selected: false, reason: "Not available" },
    ])
    expect(colour?.choices.map((choice) => choice.reason)).toEqual([null, "Not available"])
  })
})

describe("closedReason", () => {
  it("is null for a value that is a link, the chosen one with its reason included, and the reason otherwise", () => {
    const choice = { value: "Included", variant_id: "variant_in", selected: false, reason: null }
    expect(closedReason(choice)).toBeNull()
    expect(closedReason({ ...choice, reason: "Sold out" })).toBe("Sold out")
    expect(closedReason({ ...choice, reason: "Sold out", selected: true })).toBeNull()
    expect(closedReason({ ...choice, variant_id: null, reason: "Not available" })).toBe(
      "Not available"
    )
  })
})

describe("the stock and dispatch lines", () => {
  const ready = { icon: "truck", lead: "Ready to ship.", rest: "Leaves within 2 days." }

  it("writes a one-of-a-kind piece as the one in the photographs, beside a neem dot", () => {
    expect(stockLine(1, "one_of_a_kind")).toEqual({
      mark: "dot",
      lead: "One of a kind.",
      rest: "The piece in the photos is the one you get.",
    })
    expect(dispatchLine(facts({ stock_nature: "one_of_a_kind" }), "in_stock")).toEqual(ready)
  })

  it("counts a small batch in digits beside the last-few dot while five or fewer are left, and says in stock past the ceiling", () => {
    expect(stockLine(1, "small_batch")).toEqual({
      mark: "last-few",
      lead: "1 left in this batch",
      rest: null,
    })
    expect(stockLine(3, "small_batch")).toEqual({
      mark: "last-few",
      lead: "3 left in this batch",
      rest: null,
    })
    expect(stockLine(5, "small_batch")?.lead).toBe("5 left in this batch")
    expect(stockLine(6, "small_batch")).toEqual({ mark: "dot", lead: "In stock", rest: null })
  })

  // The old availabilityLines case, as the stock line of the variant as it stands now, which ends
  // with when it was read (ADR 0137).
  it("marks a temporarily reserved piece with the clock and says why and when it was checked, keeping its dispatch line", () => {
    const batch = facts({ stock_nature: "small_batch" })
    // 2:34 pm in India.
    const checkedAt = new Date("2026-12-18T09:04:00.000Z")
    expect(variantStockLine(variantNow("temporarily_reserved", 0), batch, checkedAt)).toEqual({
      mark: "clock",
      lead: "Temporarily reserved",
      rest: "Someone is paying for the last one right now. If their payment doesn't go through, it's back within 10 minutes. Checked at 2:34 pm.",
    })
    expect(dispatchLine(batch, "temporarily_reserved")).toEqual(ready)
    // Any other state is its count's line, with no time.
    expect(variantStockLine(variantNow("in_stock", 3), batch, checkedAt)).toEqual(
      stockLine(3, "small_batch")
    )
    expect(
      variantStockLine(
        variantNow("sold_out", 0),
        facts({ stock_nature: "one_of_a_kind" }),
        checkedAt
      )
    ).toEqual(stockLine(0, "one_of_a_kind"))
  })

  it("writes the made-to-order lead time on the dispatch line, with no stock line, as a fact and not a warning", () => {
    const bedspread = facts({
      stock_nature: "made_to_order",
      dispatch_days_min: 21,
      dispatch_days_max: 28,
    })
    expect(stockLine(3, "made_to_order")).toBeNull()
    expect(dispatchLine(bedspread, "made_to_order")).toEqual({
      icon: "clock",
      lead: "Made after you order.",
      rest: "Leaves in 21 to 28 days.",
    })
    expect(
      dispatchLine(
        facts({ stock_nature: "made_to_order", dispatch_days_min: 10, dispatch_days_max: 10 }),
        "made_to_order"
      )?.rest
    ).toBe("Leaves in 10 days.")
  })

  it("starts the small text with the words of the store's own stock nature, until the piece sells", () => {
    expect(stockLine(3, "small_batch", "Seasonal batch")).toEqual({
      mark: "last-few",
      lead: "3 left in this batch",
      rest: "Seasonal batch.",
    })
    expect(stockLine(6, "small_batch", "seasonal batch")?.rest).toBe("Seasonal batch.")
    expect(stockLine(1, "one_of_a_kind", "Museum piece")).toEqual({
      mark: "dot",
      lead: "One of a kind.",
      rest: "Museum piece. The piece in the photos is the one you get.",
    })
    expect(stockLine(0, "small_batch", "Seasonal batch")?.rest).toBeNull()
    const ordered = facts({
      stock_nature: "made_to_order",
      stock_nature_words: "Woven to order",
      dispatch_days_min: 21,
      dispatch_days_max: 28,
    })
    expect(dispatchLine(ordered, "made_to_order")).toEqual({
      icon: "clock",
      lead: "Made after you order.",
      rest: "Woven to order. Leaves in 21 to 28 days.",
    })
  })

  it("says a sold one-of-a-kind piece has found a home, and any other sold piece is sold out, with no dispatch line", () => {
    expect(stockLine(0, "one_of_a_kind")).toEqual({
      mark: "home",
      lead: "This piece has found a home",
      rest: null,
    })
    expect(stockLine(0, "small_batch")).toEqual({ mark: "ring", lead: "Sold out", rest: null })
    expect(dispatchLine(facts({ stock_nature: "one_of_a_kind" }), "sold_out")).toBeNull()
  })

  it("writes no made-to-order line while either day count is missing, which the gate keeps hidden", () => {
    const missing = facts({ stock_nature: "made_to_order", dispatch_days_min: null })
    expect(dispatchLine(missing, "made_to_order")).toBeNull()
    expect(madeToOrderTag(missing)).toBe("Made to order")
  })

  it("writes one dispatch day in the singular, and none while the days aren't recorded", () => {
    expect(dispatchLine(facts({ dispatch_days_max: 1 }), "in_stock")?.rest).toBe(
      "Leaves within 1 day."
    )
    expect(dispatchLine(facts({ dispatch_days_max: null }), "in_stock")).toBeNull()
  })

  it("names a made-to-order bag line's days in its tag", () => {
    expect(madeToOrderTag(facts({ dispatch_days_min: 21, dispatch_days_max: 28 }))).toBe(
      "Made to order, 21 to 28 days"
    )
  })
})

describe("serviceLine", () => {
  it("states cash on delivery and the returns window from the piece's flags and the business record", () => {
    expect(serviceLine(facts({ stock_nature: "small_batch" }))).toEqual({
      text: "Cash on delivery available. Return it within 7 days of delivery and we'll pick it up free.",
      tone: "muted",
    })
    expect(serviceLine(facts({ cod_eligible: false, returnable: false })).text).toBe(
      "No cash on delivery. You can't return this piece."
    )
  })

  it("writes made to order in ink, as one fact", () => {
    expect(
      serviceLine(facts({ stock_nature: "made_to_order", cod_eligible: false, returnable: false }))
    ).toEqual({
      text: "Made to order: no returns, no cash on delivery.",
      tone: "ink",
    })
  })
})

describe("buyBarLine", () => {
  const madeToOrder = {
    stock_nature: "made_to_order",
    cod_eligible: false,
    returnable: false,
  } as const

  it("names a made-to-order piece's terms in ink, the service line's words", () => {
    const bedspread = product({
      variants: [variant({ availability: "made_to_order" })],
      facts: madeToOrder,
    })
    expect(buyBarLine(bedspread, bedspread.variants[0]!)).toEqual({
      text: "Made to order: no returns, no cash on delivery.",
      tone: "ink",
    })
  })

  it("names the chosen option of a piece with more than one variant in dust, as the bag does", () => {
    expect(buyBarLine(saree, notIncluded)).toEqual({
      text: "Blouse piece: Not included",
      tone: "muted",
    })
    expect(buyBarLine(saree, included)?.text).toBe("Blouse piece: Included")
  })

  it("names the terms when a made-to-order piece has options too", () => {
    const both = product({ variants: [notIncluded, included], facts: madeToOrder })
    expect(buyBarLine(both, notIncluded)?.text).toBe(
      "Made to order: no returns, no cash on delivery."
    )
  })

  it("names nothing for a piece of one variant that is not made to order", () => {
    const batch = product({ facts: { stock_nature: "small_batch" } })
    expect(buyBarLine(batch, batch.variants[0]!)).toBeNull()
    const one = product()
    expect(buyBarLine(one, one.variants[0]!)).toBeNull()
  })
})

describe("policySentences", () => {
  it("writes the returns window and cash on delivery from the piece's flags and the business record", () => {
    expect(policySentences(facts({ stock_nature: "small_batch" }))).toEqual({
      returns: "Return it within 7 days of delivery and we'll pick it up free.",
      cod: "Cash on delivery available.",
    })
    expect(policySentences(facts({ cod_eligible: false, returnable: false }))).toEqual({
      returns: "You can't return this piece.",
      cod: "No cash on delivery.",
    })
  })

  it("gives a made-to-order piece's refusals their reason", () => {
    expect(
      policySentences(
        facts({ stock_nature: "made_to_order", cod_eligible: false, returnable: false })
      )
    ).toEqual({
      returns: "You can't return this piece (made to order).",
      cod: "No cash on delivery (made to order).",
    })
  })
})

describe("provenance", () => {
  it("says the piece is from its village or cluster, when the operator named one, then the district", () => {
    expect(provenance(facts({ cluster: "Nanoor" }))).toBe(" from Nanoor, Birbhum, West Bengal.")
  })

  it("says the craft is the district's otherwise, with no second sentence", () => {
    expect(provenance(facts())).toBe(", a craft of Birbhum, West Bengal.")
  })
})

describe("soldNote", () => {
  it("counts the craft's other pieces still in the stall and leads to more of the craft", () => {
    expect(soldNote(kantha, 10)).toEqual({
      text: "10 other Kantha pieces are still in the stall.",
      link: "See more Kantha",
    })
    expect(soldNote(kantha, 1)).toMatchObject({
      text: "1 other Kantha piece is still in the stall.",
    })
  })

  it("says nothing while the stall's count is unknown, or when it holds no other", () => {
    expect(soldNote(kantha, null)).toBeNull()
    expect(soldNote(kantha, 0)).toBeNull()
  })
})

describe("factRows", () => {
  it("writes the material plainly, then the recorded specs with their units", () => {
    expect(factRows(facts({ materials: ["plant fibre", "paint"] }))).toEqual([
      { term: "Material", detail: "Plant fibre and paint" },
      { term: "Length", detail: "200 cm" },
      { term: "Width", detail: "70 cm" },
    ])
  })

  it("adds the making method only when one is stated, and the loom of a handwoven piece", () => {
    expect(factRows(facts({ making_method: "Hand embroidered" }))[1]).toEqual({
      term: "Making method",
      detail: "Hand embroidered",
    })
    expect(factRows(facts({ making_method: "Handwoven", loom_type: "pit" })).slice(1, 3)).toEqual([
      { term: "Making method", detail: "Handwoven" },
      { term: "Loom", detail: "Pit loom" },
    ])
    expect(factRows(facts({ making_method: null })).map((row) => row.term)).not.toContain(
      "Making method"
    )
  })

  it("holds at most six rows", () => {
    const rows = factRows(
      facts({
        making_method: "Handwoven",
        loom_type: "frame",
        specs: [
          { term: "Saree length", value: "5.5", unit: "m" },
          { term: "Width", value: "110", unit: "cm" },
          { term: "Weight", value: "480", unit: "g" },
          { term: "Dyes", value: "Natural indigo" },
          { term: "Pattern", value: "Running stitch" },
        ],
      })
    )
    expect(rows).toHaveLength(FACTS_MAX_ROWS)
    expect(rows.map((row) => row.term)).toEqual([
      "Material",
      "Making method",
      "Loom",
      "Saree length",
      "Width",
      "Weight",
    ])
    expect(rows[3]).toEqual({ term: "Saree length", detail: "5.5 m" })
  })
})

describe("aboutRows", () => {
  it("follows the facts with what's included and the care, each a wide row of its own", () => {
    expect(
      aboutRows(
        facts({
          materials: ["textile"],
          specs: [],
          whats_included: {
            items: [
              { quantity: 1, item: "saree" },
              { quantity: 2, item: "tassels", note: "spare" },
            ],
            excludes: ["blouse piece"],
          },
          care_text: "Dry clean.",
        })
      )
    ).toEqual([
      { term: "Material", detail: "Textile" },
      {
        term: "What's included",
        detail: "One saree and two tassels (spare). Blouse piece not included.",
        wide: true,
      },
      { term: "Care", detail: "Dry clean.", wide: true },
    ])
  })

  it("leaves the assorted note to the price's side, and asks for a care nobody wrote", () => {
    const rows = aboutRows(
      facts({
        is_assorted: true,
        assorted_note: "One fan, design chosen by us; the photographs show the range",
        whats_included: { items: [{ quantity: 1, item: "hand fan" }], excludes: [] },
        care_text: null,
      })
    )
    expect(rows.find((row) => row.term === "What's included")?.detail).toBe("One hand fan.")
    expect(rows.at(-1)).toEqual({
      term: "Care",
      detail: "Ask us how to care for this piece",
      href: "https://wa.me/917477793196",
      wide: true,
    })
    expect(
      aboutRows(facts({ whats_included: { items: [], excludes: [] } })).map((row) => row.term)
    ).not.toContain("What's included")
  })
})

describe("galleryPhotos", () => {
  const images = [
    productImage(),
    productImage({
      id: "img_2",
      url: "https://media.localhost/kantha-stole-2.webp",
      shot_type: "detail",
    }),
  ]

  it("names each photograph by its shot role, and captions a one-of-a-kind piece's photographs the same way", () => {
    const photos = galleryPhotos(
      images,
      facts({ stock_nature: "one_of_a_kind" }),
      "Kantha stole in indigo"
    )
    expect(photos.map((photo) => photo.label)).toEqual(["The whole piece.", "Up close."])
    expect(photos.map((photo) => photo.caption)).toEqual(["The whole piece.", "Up close."])
    expect(photos.map((photo) => photo.batch)).toEqual([false, false])
  })

  it("captions a small batch's photographs as the batch's, each still named by its shot role", () => {
    const photos = galleryPhotos(
      images,
      facts({ stock_nature: "small_batch" }),
      "Kantha stole in indigo"
    )
    expect(photos.map((photo) => photo.caption)).toEqual([BATCH_CAPTION, BATCH_CAPTION])
    expect(photos.map((photo) => photo.label)).toEqual(["The whole piece.", "Up close."])
    expect(photos.map((photo) => photo.batch)).toEqual([true, true])
    expect(BATCH_CAPTION).toBe(
      "These photos show the batch. Yours is one of its near-identical pieces."
    )
  })

  it("captions the first photograph of an assorted design with the disclosure, never as a batch", () => {
    const photos = galleryPhotos(
      images,
      facts({ stock_nature: "small_batch", is_assorted: true }),
      "Kantha stole in indigo"
    )
    expect(photos.map((photo) => photo.caption)).toEqual([ASSORTED_CAPTION, "Up close."])
    expect(photos.map((photo) => photo.batch)).toEqual([false, false])
    expect(ASSORTED_CAPTION).toBe("This photo shows the full set. We choose the one you get.")
  })

  it("describes a photograph by its own alt text, and by the piece's name where it has none", () => {
    expect(galleryPhotos(images, facts(), "Kantha stole in indigo")[0]?.alt).toBe(
      "The stole laid flat, rows of red running stitch across undyed tussar"
    )
    expect(
      galleryPhotos([productImage({ alt: "" })], facts(), "Kantha stole in indigo")[0]?.alt
    ).toBe("Kantha stole in indigo")
  })

  it("adds the credit only when its licence requires attribution", () => {
    const credited = productImage({
      licence: "CC BY-SA 4.0",
      credit: "Photo: Amit Sen, Wikimedia Commons",
      requires_attribution: true,
    })
    expect(galleryPhotos([credited], facts(), "Kantha stole in indigo")[0]?.caption).toBe(
      "The whole piece. Photo: Amit Sen, Wikimedia Commons."
    )
    expect(
      galleryPhotos(
        [{ ...credited, requires_attribution: false }],
        facts(),
        "Kantha stole in indigo"
      )[0]?.caption
    ).toBe("The whole piece.")
  })
})
