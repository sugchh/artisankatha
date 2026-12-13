// @ts-expect-error slice 41 brings the craft registry
import { CatalogQuery, findCraft, toPaise, type Craft } from "@artisankatha/shared"

import {
  // @ts-expect-error slice 58 brings the availability route, with the payment holds
  availabilityDto,
  // @ts-expect-error slice 34 brings the arrival batches
  batchesOf,
  productDto,
  resolveCatalog,
  // @ts-expect-error slice 72 brings the Blog's piece picker
  searchPieces,
  similarTo,
} from "../resolver"
// @ts-expect-error slice 42 brings the search text
import { searchTextOf, type ShownPiece } from "../shape"

// The resolver over a small shown catalogue (ADR-27, 03 §3.8.7): scope,
// facets counted without their own filter, search with alias expansion, item
// types' plurals, common spellings and crafts' native names (ADR-336) and
// "did you mean", sorts, pagination, the sold-out rule and the batches list.
// The pieces are already shown: the gate ran in the load (load.ts), and this
// file never sees a hidden one.

type PieceOptions = {
  handle: string
  title: string
  craft: string
  type: string
  /** The item type's plural, from its metadata; by default the type's name with an "s". */
  plural?: string | null
  category?: string
  price: number
  created_at: string
  availability?: "in_stock" | "made_to_order" | "sold_out"
  available?: number
  batch?: { handle: string; title: string; arrived_on: string }
  district?: string
  sku?: string
  /** The piece's first photograph; by default one named for its handle. */
  image?: { url: string; alt: string } | null
}

const photo = (handle: string) => ({ url: `https://media.localhost/${handle}.webp`, alt: handle })

// The store's builder makes a fixture without the craft registry (slice 41) and the search text
// (slice 42): a craft is its key and its key's name, and the search text is empty (ADR 0110). The
// cases that read either wait for their slice. The old case of specific pieces by handle is gone:
// nothing in the old store asks the catalogue for pieces by handle (ADR 0114).
function piece(options: PieceOptions): ShownPiece {
  const name = options.craft.charAt(0).toUpperCase() + options.craft.slice(1)
  const craft = (findCraft?.(options.craft) ?? { handle: options.craft, name }) as Craft
  const slug = options.type.toLowerCase().replace(/[^a-z0-9]+/g, "-")
  const availability = options.availability ?? "in_stock"
  const available = options.available ?? (availability === "sold_out" ? 0 : 2)
  const district = options.district ?? "Birbhum"
  const categories = [options.category ?? "textiles"]
  const batch = options.batch ? { ...options.batch, note: null } : null
  const plural = options.plural === undefined ? `${options.type.toLowerCase()}s` : options.plural
  return {
    created_at: options.created_at,
    card: {
      id: `prod_${options.handle}`,
      handle: options.handle,
      title: options.title,
      // @ts-expect-error slice 41 brings the card's craft and place
      subtitle: null,
      image: options.image === undefined ? photo(options.handle) : options.image,
      craft: { handle: craft.handle, name: craft.name },
      place: {
        district,
        state_code: "in-wb",
        state_name: "West Bengal",
        origin_confidence: "craft_association",
      },
      price_paise: toPaise(options.price),
      stock_nature: availability === "made_to_order" ? "made_to_order" : "small_batch",
      is_assorted: false,
      availability,
      available_quantity: available,
      arrived_on: batch?.arrived_on ?? null,
      updated_at: options.created_at,
    },
    craft,
    // @ts-expect-error slice 42 brings an item type's plural
    type: { key: slug, label: options.type, plural },
    categories,
    batch,
    search_text:
      searchTextOf?.({
        title: options.title,
        subtitle: null,
        craft,
        type: { value: options.type, plural },
        district,
        cluster: null,
        skus: options.sku ? [options.sku] : [],
      }) ?? "",
    product: {
      handle: options.handle,
      title: options.title,
      subtitle: null,
      description: null,
      type: { slug, value: options.type },
      category: { handle: categories[0]!, name: categories[0]! },
      images: [],
    },
    variants: [
      {
        id: `variant_${options.handle}`,
        title: "Standard",
        sku: options.sku ?? null,
        price_paise: toPaise(options.price),
        options: [],
        availability,
        available_quantity: available,
      },
    ],
    facts: {
      craft_key: craft.handle,
      // @ts-expect-error slice 41 brings a piece's place, and slice 35 its GST rate class
      state_code: "in-wb",
      state_name: "West Bengal",
      district,
      cluster: null,
      origin_confidence: "craft_association",
      whats_included: { items: [{ quantity: 1, item: options.type.toLowerCase() }], excludes: [] },
      is_assorted: false,
      assorted_note: null,
      stock_nature: availability === "made_to_order" ? "made_to_order" : "small_batch",
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      cod_eligible: true,
      returnable: true,
      making_method: null,
      loom_type: null,
      materials: ["textile"],
      specs: [{ key: "length", value: "30", unit: "cm" }],
      care_text: null,
      gst_rate_class: "flat_5",
    },
  }
}

const SEPTEMBER = { handle: "september-2026", title: "September 2026", arrived_on: "2026-09-25" }
const AUGUST = { handle: "august-2026", title: "August 2026", arrived_on: "2026-08-14" }
const MID_SEPTEMBER = {
  handle: "mid-september-2026",
  title: "Mid-September 2026",
  arrived_on: "2026-09-16",
}

// A Kantha saree of Textiles unless the options say otherwise.
const pieceAt = (handle: string, created_at: string, overrides: Partial<PieceOptions> = {}) =>
  piece({
    handle,
    title: handle,
    craft: "kantha",
    type: "Saree",
    price: 3000,
    created_at,
    ...overrides,
  })

const pieces: ShownPiece[] = [
  piece({
    handle: "indigo-saree",
    title: "Indigo Kantha saree",
    craft: "kantha",
    type: "Saree",
    price: 3200,
    created_at: "2026-09-25T10:00:00Z",
    batch: SEPTEMBER,
    sku: "KANTHA-SAR-001",
  }),
  piece({
    handle: "red-cushion",
    title: "Red Kantha cushion cover",
    craft: "kantha",
    type: "Cushion cover",
    category: "home-and-living",
    price: 950,
    created_at: "2026-09-24T10:00:00Z",
    batch: SEPTEMBER,
  }),
  piece({
    handle: "bell-metal-owl",
    title: "Dokra owl",
    craft: "dokra",
    type: "Figurine",
    category: "art",
    price: 1800,
    created_at: "2026-09-23T10:00:00Z",
    batch: SEPTEMBER,
    district: "Bankura",
    sku: "DOKRA-FIG-001",
  }),
  piece({
    handle: "sabai-basket",
    title: "Sabai storage basket",
    craft: "sabai",
    type: "Basket",
    category: "home-and-living",
    price: 12000,
    created_at: "2026-08-14T10:00:00Z",
    batch: AUGUST,
    district: "Purulia",
  }),
  piece({
    handle: "sold-necklace",
    title: "Dokra necklace",
    craft: "dokra",
    type: "Necklace",
    category: "jewellery",
    price: 2400,
    created_at: "2026-08-10T10:00:00Z",
    availability: "sold_out",
    batch: AUGUST,
  }),
  piece({
    handle: "made-to-order-stole",
    title: "Kantha stole, made to order",
    craft: "kantha",
    type: "Stole",
    price: 4500,
    created_at: "2026-07-01T10:00:00Z",
    availability: "made_to_order",
  }),
]

const query = (params: Record<string, unknown> = {}) => CatalogQuery.parse(params)
const handles = (result: ReturnType<typeof resolveCatalog>) =>
  result.cards.map((card) => card.handle)

describe("resolveCatalog", () => {
  it.skip("slice 41: lists in-stock and made-to-order pieces newest first, never a sold one, with facets and batches", () => {
    const result = resolveCatalog(pieces, query())
    expect(handles(result)).toEqual([
      "indigo-saree",
      "red-cushion",
      "bell-metal-owl",
      "sabai-basket",
      "made-to-order-stole",
    ])
    expect(result.total).toBe(5)
    expect(result).toMatchObject({ page: 1, page_size: 24, page_count: 1, did_you_mean: null })
    // @ts-expect-error slice 41 brings the craft facet
    expect(result.facets.craft).toEqual([
      {
        key: "kantha",
        label: "Kantha",
        count: 3,
        images: [photo("indigo-saree"), photo("red-cushion"), photo("made-to-order-stole")],
      },
      { key: "dokra", label: "Dokra", count: 1, images: [photo("bell-metal-owl")] },
      { key: "sabai", label: "Sabai", count: 1, images: [photo("sabai-basket")] },
    ])
    expect(result.facets.type.map((value) => value.key)).toEqual([
      "basket",
      "cushion-cover",
      "figurine",
      "saree",
      "stole",
    ])
    expect(result.facets.price).toEqual([
      { key: "under-1000", label: "Under ₹1,000", count: 1 },
      { key: "1000-2999", label: "₹1,000 to ₹2,999", count: 1 },
      { key: "3000-9999", label: "₹3,000 to ₹9,999", count: 2 },
      { key: "10000-and-over", label: "₹10,000 and over", count: 1 },
    ])
    // Batches count every shown piece, the sold one included: it is still a piece of its batch.
    // @ts-expect-error slice 34 brings the arrival batches
    expect(result.batches).toEqual([
      { ...SEPTEMBER, note: null, count: 3 },
      { ...AUGUST, note: null, count: 2 },
    ])
    expect(result.applied).toEqual({
      q: null,
      category: null,
      craft: [],
      type: [],
      price: [],
      batch: null,
      handle: [],
      id: [],
      sort: "newest",
    })
  })

  it.skip("slice 34: scopes by category and by batch", () => {
    expect(handles(resolveCatalog(pieces, query({ category: "home-and-living" })))).toEqual([
      "red-cushion",
      "sabai-basket",
    ])
    expect(handles(resolveCatalog(pieces, query({ batch: "august-2026" })))).toEqual([
      "sabai-basket",
    ])
    expect(resolveCatalog(pieces, query({ category: "nothing" })).total).toBe(0)
  })

  it.skip("slice 41: counts each facet with the other filters applied but not its own", () => {
    const result = resolveCatalog(pieces, query({ craft: "kantha" }))
    expect(handles(result)).toEqual(["indigo-saree", "red-cushion", "made-to-order-stole"])
    // @ts-expect-error slice 41 brings the craft facet
    expect(result.facets.craft.map((value) => value.count)).toEqual([3, 1, 1])
    // Kantha has no basket and no figurine: they stay, at zero, in their places.
    expect(result.facets.type.map((value) => [value.key, value.count])).toEqual([
      ["basket", 0],
      ["cushion-cover", 1],
      ["figurine", 0],
      ["saree", 1],
      ["stole", 1],
    ])
    expect(result.facets.price.map((value) => [value.key, value.count])).toEqual([
      ["under-1000", 1],
      ["1000-2999", 0],
      ["3000-9999", 2],
      ["10000-and-over", 0],
    ])

    const narrowed = resolveCatalog(pieces, query({ craft: "kantha", price: "under-1000" }))
    expect(handles(narrowed)).toEqual(["red-cushion"])
    // @ts-expect-error slice 41 brings the craft facet
    expect(narrowed.facets.craft).toEqual([
      { key: "kantha", label: "Kantha", count: 1, images: [photo("red-cushion")] },
      { key: "dokra", label: "Dokra", count: 0, images: [] },
      { key: "sabai", label: "Sabai", count: 0, images: [] },
    ])
    expect(narrowed.facets.price.map((value) => [value.key, value.count])).toEqual([
      ["under-1000", 1],
      ["1000-2999", 0],
      ["3000-9999", 2],
      ["10000-and-over", 0],
    ])
  })

  it.skip("slice 41: keeps every value the scope carries, at zero where the other filters leave it no piece, and the four price bands (ADR-150)", () => {
    // A basket narrows the crafts to Sabai; Kantha and Dokra stay at zero, and
    // the bands the basket's price misses stay too.
    const basket = resolveCatalog(pieces, query({ type: "basket" }))
    expect(handles(basket)).toEqual(["sabai-basket"])
    // The crafts keep the scope's order, most pieces first, whatever the filter.
    // @ts-expect-error slice 41 brings the craft facet
    expect(basket.facets.craft.map((value) => [value.key, value.count])).toEqual([
      ["kantha", 0],
      ["dokra", 0],
      ["sabai", 1],
    ])
    // @ts-expect-error slice 41 brings the craft facet
    expect(resolveCatalog(pieces, query()).facets.craft.map((value) => value.key)).toEqual([
      "kantha",
      "dokra",
      "sabai",
    ])
    expect(basket.facets.price.map((value) => [value.key, value.count])).toEqual([
      ["under-1000", 0],
      ["1000-2999", 0],
      ["3000-9999", 0],
      ["10000-and-over", 1],
    ])
    // A category's scope carries only its own values: Home and living has a
    // cushion cover and a basket, so no saree or figurine is listed at zero.
    const home = resolveCatalog(pieces, query({ category: "home-and-living", craft: "sabai" }))
    expect(home.facets.type.map((value) => [value.key, value.count])).toEqual([
      ["basket", 1],
      ["cushion-cover", 0],
    ])
    // @ts-expect-error slice 41 brings the craft facet
    expect(home.facets.craft.map((value) => [value.key, value.count])).toEqual([
      ["kantha", 1],
      ["sabai", 1],
    ])
    // A scope with nothing in it lists no craft or type, and the bands at zero.
    const empty = resolveCatalog(pieces, query({ category: "nothing" }))
    // @ts-expect-error slice 41 brings the craft facet
    expect(empty.facets.craft).toEqual([])
    expect(empty.facets.type).toEqual([])
    expect(empty.facets.price.map((value) => value.count)).toEqual([0, 0, 0, 0])
  })

  it.skip("slice 42: names each item type's plural from its metadata, or none", () => {
    const result = resolveCatalog(
      [
        pieceAt("diary", "2026-09-25T10:00:00Z", { type: "Diary", plural: "diaries" }),
        pieceAt("hat", "2026-09-24T10:00:00Z", { type: "Hat", plural: null }),
      ],
      query({ type: "diary" })
    )
    // @ts-expect-error slice 42 brings an item type's plural
    expect(result.facets.type.map((value) => [value.key, value.count, value.plural])).toEqual([
      ["diary", 1, "diaries"],
      ["hat", 1, null],
    ])
  })

  it.skip("slice 41: gives each craft and item type the first photographs of its newest listed pieces, ten at most, wherever their page is", () => {
    // A batch of 24 Kantha pieces fills the first page, so Dokra's pieces are
    // on the second page; the answer still carries their photographs, the
    // one in a batch before the undated one (ADR-100).
    const kanthaBatch = Array.from({ length: 24 }, (_, index) =>
      pieceAt(`kantha-${String(index).padStart(2, "0")}`, "2026-09-25T10:00:00Z", {
        batch: SEPTEMBER,
      })
    )
    const dokra = [
      pieceAt("dokra-older", "2026-08-01T10:00:00Z", { craft: "dokra", type: "Figurine" }),
      pieceAt("dokra-newer", "2026-08-02T10:00:00Z", {
        craft: "dokra",
        type: "Figurine",
        batch: AUGUST,
      }),
    ]
    const result = resolveCatalog([...kanthaBatch, ...dokra], query())
    expect(handles(result)).not.toContain("dokra-newer")
    // @ts-expect-error slice 41 brings the craft facet
    expect(result.facets.craft.find((value) => value.key === "dokra")?.images).toEqual([
      photo("dokra-newer"),
      photo("dokra-older"),
    ])
    // @ts-expect-error slice 41 brings each value's photographs
    expect(result.facets.type.find((value) => value.key === "figurine")?.images).toEqual([
      photo("dokra-newer"),
      photo("dokra-older"),
    ])
    // Kantha's ten newest of its 24, which arrived together and were entered
    // at one moment, so in handle order.
    // @ts-expect-error slice 41 brings the craft facet
    expect(result.facets.craft.find((value) => value.key === "kantha")?.images).toEqual(
      ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09"].map((n) => photo(`kantha-${n}`))
    )
    // Price bands carry no photograph.
    expect(result.facets.price.every((value) => !("images" in value))).toBe(true)
  })

  it.skip("slice 41: never takes a photograph from a sold piece, even one the answer lists by handle", () => {
    const dokra = [
      pieceAt("dokra-sold", "2026-09-25T10:00:00Z", {
        craft: "dokra",
        type: "Figurine",
        batch: SEPTEMBER,
        availability: "sold_out",
      }),
      pieceAt("dokra-listed", "2026-08-14T10:00:00Z", {
        craft: "dokra",
        type: "Figurine",
        batch: AUGUST,
      }),
    ]
    const listed = resolveCatalog(dokra, query())
    // @ts-expect-error slice 41 brings the craft facet
    expect(listed.facets.craft).toEqual([
      { key: "dokra", label: "Dokra", count: 1, images: [photo("dokra-listed")] },
    ])
    const byHandle = resolveCatalog(dokra, query({ handle: ["dokra-sold", "dokra-listed"] }))
    // @ts-expect-error slice 41 brings the craft facet
    expect(byHandle.facets.craft).toEqual([
      { key: "dokra", label: "Dokra", count: 2, images: [photo("dokra-listed")] },
    ])
    const soldAlone = resolveCatalog(dokra, query({ handle: ["dokra-sold"] }))
    // @ts-expect-error slice 41 brings the craft facet
    expect(soldAlone.facets.craft).toEqual([{ key: "dokra", label: "Dokra", count: 1, images: [] }])
  })

  it.skip("slice 41: takes a filtered answer's photographs from the pieces its counts are, passing over a piece without one", () => {
    // Under ₹1,000 Kantha's one piece is the cushion, not the newer saree.
    const filtered = resolveCatalog(pieces, query({ price: "under-1000" }))
    // @ts-expect-error slice 41 brings the craft facet
    expect(filtered.facets.craft).toEqual([
      { key: "kantha", label: "Kantha", count: 1, images: [photo("red-cushion")] },
      { key: "dokra", label: "Dokra", count: 0, images: [] },
      { key: "sabai", label: "Sabai", count: 0, images: [] },
    ])
    // The craft facet ignores its own filter, so Dokra keeps its owl.
    const crafted = resolveCatalog(pieces, query({ craft: "kantha" }))
    // @ts-expect-error slice 41 brings the craft facet
    expect(crafted.facets.craft.find((value) => value.key === "dokra")?.images).toEqual([
      photo("bell-metal-owl"),
    ])
    const unphotographed = pieceAt("no-photo", "2026-09-25T10:00:00Z", {
      batch: SEPTEMBER,
      image: null,
    })
    const older = pieceAt("photographed", "2026-09-24T10:00:00Z", { batch: SEPTEMBER })
    const partly = resolveCatalog([unphotographed, older], query())
    // @ts-expect-error slice 41 brings the craft facet
    expect(partly.facets.craft[0]?.images).toEqual([photo("photographed")])
    // @ts-expect-error slice 41 brings each value's photographs
    expect(partly.facets.type[0]?.images).toEqual([photo("photographed")])
    const bare = resolveCatalog([unphotographed], query())
    // @ts-expect-error slice 41 brings the craft facet
    expect(bare.facets.craft[0]?.images).toEqual([])
    // @ts-expect-error slice 41 brings each value's photographs
    expect(bare.facets.type[0]?.images).toEqual([])
  })

  it.skip("slice 41: filters by several values of one facet at once", () => {
    expect(handles(resolveCatalog(pieces, query({ craft: ["dokra", "sabai"] })))).toEqual([
      "bell-metal-owl",
      "sabai-basket",
    ])
    expect(handles(resolveCatalog(pieces, query({ type: ["saree", "stole"] })))).toEqual([
      "indigo-saree",
      "made-to-order-stole",
    ])
  })

  it.skip("slice 34: orders newest by the arrival batch's day, undated pieces last, then creation, then handle", () => {
    // The seed's shape: the two batches entered interleaved and the undated
    // piece last, so creation alone would mix the batches' "Arrived" tags.
    const arrivals = [
      pieceAt("ivory-saree", "2026-09-29T10:00:00.000Z"),
      pieceAt("peach-saree", "2026-09-28T10:00:00.000Z", { batch: MID_SEPTEMBER }),
      pieceAt("indigo-saree", "2026-09-27T10:00:00.000Z", { batch: SEPTEMBER }),
      pieceAt("teal-saree", "2026-09-26T10:00:00.000Z", { batch: MID_SEPTEMBER }),
      pieceAt("green-saree", "2026-09-20T10:00:00.000Z", { batch: SEPTEMBER }),
      // Created in the same millisecond: the handle decides.
      pieceAt("black-saree-b", "2026-09-19T10:00:00.000Z", { batch: SEPTEMBER }),
      pieceAt("black-saree-a", "2026-09-19T10:00:00.000Z", { batch: SEPTEMBER }),
    ]
    expect(handles(resolveCatalog(arrivals, query()))).toEqual([
      "indigo-saree",
      "green-saree",
      "black-saree-a",
      "black-saree-b",
      "peach-saree",
      "teal-saree",
      "ivory-saree",
    ])
  })

  it("sorts by price both ways", () => {
    expect(handles(resolveCatalog(pieces, query({ sort: "price_asc" })))).toEqual([
      "red-cushion",
      "bell-metal-owl",
      "indigo-saree",
      "made-to-order-stole",
      "sabai-basket",
    ])
    expect(handles(resolveCatalog(pieces, query({ sort: "price_desc" })))[0]).toBe("sabai-basket")
  })

  it.skip("slice 42: searches title, craft names and aliases, item type, district and SKU, folding case and accents", () => {
    expect(handles(resolveCatalog(pieces, query({ q: "Dhokra" })))).toEqual(["bell-metal-owl"])
    expect(handles(resolveCatalog(pieces, query({ q: "cushion" })))).toEqual(["red-cushion"])
    expect(handles(resolveCatalog(pieces, query({ q: "Bankura" })))).toEqual(["bell-metal-owl"])
    expect(handles(resolveCatalog(pieces, query({ q: "kantha-sar-001" })))).toEqual([
      "indigo-saree",
    ])
    expect(handles(resolveCatalog(pieces, query({ q: "Kāntha saree" })))).toEqual(["indigo-saree"])
    // @ts-expect-error slice 42 brings the search
    expect(resolveCatalog(pieces, query({ q: "Dhokra" })).applied.q).toBe("Dhokra")
  })

  it.skip("slice 42: offers a craft for a misspelt empty search and nothing otherwise", () => {
    const missed = resolveCatalog(pieces, query({ q: "kanta" }))
    expect(missed.total).toBe(0)
    // @ts-expect-error slice 42 brings the search
    expect(missed.did_you_mean).toBe("Kantha")
    // @ts-expect-error slice 42 brings the search
    expect(resolveCatalog(pieces, query({ q: "ajrak" })).did_you_mean).toBeNull()
    // @ts-expect-error slice 42 brings the search
    expect(resolveCatalog(pieces, query({ q: "kantha" })).did_you_mean).toBeNull()
  })

  it("paginates 24 to a page and answers an empty page past the end", () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      piece({
        handle: `piece-${String(index).padStart(2, "0")}`,
        title: `Piece ${index}`,
        craft: "kantha",
        type: "Saree",
        price: 1000 + index,
        created_at: `2026-09-${String(30 - Math.floor(index / 2)).padStart(2, "0")}T10:00:0${index % 10}Z`,
      })
    )
    const first = resolveCatalog(many, query())
    expect(first.cards).toHaveLength(24)
    expect(first).toMatchObject({ total: 30, page: 1, page_count: 2 })
    const second = resolveCatalog(many, query({ page: 2 }))
    expect(second.cards).toHaveLength(6)
    expect(second.page).toBe(2)
    expect(resolveCatalog(many, query({ page: 3 })).cards).toEqual([])
  })
})

describe("search in an item type's plural, a common spelling or a craft's native name (ADR-336)", () => {
  const stall = [
    pieceAt("kantha-saree", "2026-09-25T10:00:00Z", { title: "Indigo Kantha saree" }),
    pieceAt("kantha-diary", "2026-09-24T10:00:00Z", {
      title: "Sky blue floral diary",
      type: "Diary",
      plural: "diaries",
    }),
    pieceAt("sabai-basket", "2026-09-23T10:00:00Z", {
      title: "Sabai storage basket",
      craft: "sabai",
      type: "Basket",
      district: "Jhargram",
    }),
    pieceAt("dokra-set", "2026-09-22T10:00:00Z", {
      title: "Dokra necklace and earrings",
      craft: "dokra",
      type: "Jewellery set",
      plural: "jewellery sets",
      district: "Bankura",
    }),
    pieceAt("dokra-owl", "2026-09-21T10:00:00Z", {
      title: "Dokra owl",
      craft: "dokra",
      type: "Figurine",
      district: "Bankura",
    }),
  ]
  const found = (q: string) => handles(resolveCatalog(stall, query({ q })))

  it.skip("slice 42: finds an item type by the plural its record names, as by its singular", () => {
    expect(found("saree")).toEqual(["kantha-saree"])
    expect(found("sarees")).toEqual(["kantha-saree"])
    expect(found("diary")).toEqual(["kantha-diary"])
    expect(found("diaries")).toEqual(["kantha-diary"])
    expect(found("baskets")).toEqual(["sabai-basket"])
    expect(found("Kantha diaries")).toEqual(["kantha-diary"])
  })

  it.skip("slice 42: finds a piece by a common spelling of its item type: sari and saris as saree, jewelry as jewellery", () => {
    expect(found("sari")).toEqual(["kantha-saree"])
    expect(found("Saris")).toEqual(["kantha-saree"])
    expect(found("jewellery")).toEqual(["dokra-set"])
    expect(found("jewelry")).toEqual(["dokra-set"])
    expect(found("dokra jewelry")).toEqual(["dokra-set"])
  })

  it.skip("slice 42: finds a craft's pieces by its native name", () => {
    expect(found("কাঁথা")).toEqual(["kantha-saree", "kantha-diary"])
    expect(found("ডোকরা")).toEqual(["dokra-set", "dokra-owl"])
    expect(found("কথা")).toEqual([])
  })

  it.skip("slice 42: offers no craft for a word that names an item type, so sari never suggests Sabai", () => {
    // @ts-expect-error slice 42 brings the search
    expect(resolveCatalog(stall, query({ q: "sari" })).did_you_mean).toBeNull()
    const noSarees = stall.filter((candidate) => candidate.card.handle !== "kantha-saree")
    const sari = resolveCatalog(noSarees, query({ q: "sari" }))
    expect(sari.total).toBe(0)
    // @ts-expect-error slice 42 brings the search
    expect(sari.did_you_mean).toBeNull()
  })

  it.skip("slice 42: weighs a craft for the words beside an item type's", () => {
    const missed = resolveCatalog(stall, query({ q: "kanta saree" }))
    expect(missed.total).toBe(0)
    // @ts-expect-error slice 42 brings the search
    expect(missed.did_you_mean).toBe("Kantha")
    // @ts-expect-error slice 42 brings the search
    expect(resolveCatalog(stall, query({ q: "sabai sarees" })).did_you_mean).toBeNull()
  })
})

describe("resolveCatalog in a craft's scope with its sold pieces last (ADR-146)", () => {
  // Two Dokra pieces that can be bought and two sold ones, each sold piece
  // placed where a sort would otherwise lead with it: the turtle is the
  // newest piece and sits between the two listed prices, the elephant the
  // cheapest. A sold Kantha piece shows on no other scope.
  const dokra = (handle: string, price: number, created_at: string, overrides = {}) =>
    pieceAt(handle, created_at, {
      craft: "dokra",
      type: "Figurine",
      category: "art",
      price,
      batch: AUGUST,
      ...overrides,
    })
  const record = [
    dokra("dokra-owl", 1800, "2026-08-01T10:00:00Z"),
    dokra("dokra-horse", 5200, "2026-08-02T10:00:00Z"),
    dokra("dokra-turtle", 2200, "2026-09-25T10:00:00Z", {
      batch: SEPTEMBER,
      availability: "sold_out",
    }),
    dokra("dokra-elephant", 900, "2026-08-03T10:00:00Z", { availability: "sold_out" }),
    pieceAt("kantha-saree", "2026-09-20T10:00:00Z", { batch: SEPTEMBER, category: "art" }),
    pieceAt("kantha-sold-saree", "2026-09-21T10:00:00Z", {
      batch: SEPTEMBER,
      category: "art",
      availability: "sold_out",
    }),
  ]
  const craftScope = (params: Record<string, unknown> = {}) =>
    resolveCatalog(record, query({ craft: "dokra", sold: "last", ...params }))

  it.skip("slice 41: puts the craft's sold pieces after every piece that can be bought, in each sort", () => {
    expect(handles(craftScope())).toEqual([
      "dokra-horse",
      "dokra-owl",
      "dokra-turtle",
      "dokra-elephant",
    ])
    expect(handles(craftScope({ sort: "price_asc" }))).toEqual([
      "dokra-owl",
      "dokra-horse",
      "dokra-elephant",
      "dokra-turtle",
    ])
    expect(handles(craftScope({ sort: "price_desc" }))).toEqual([
      "dokra-horse",
      "dokra-owl",
      "dokra-turtle",
      "dokra-elephant",
    ])
  })

  it.skip("slice 41: counts the sold pieces in the scope's total and its facets, and keeps them last under a filter", () => {
    const result = craftScope()
    expect(result.total).toBe(4)
    expect(result.cards.map((card) => card.availability)).toEqual([
      "in_stock",
      "in_stock",
      "sold_out",
      "sold_out",
    ])
    // The photographs are still the pieces that can be bought, newest first,
    // never the sold turtle or elephant. The craft is the scope here, not a filter: the stall's
    // Kantha saree is no value of this page's item types, at zero or at all.
    expect(result.facets.type).toEqual([
      {
        key: "figurine",
        label: "Figurine",
        count: 4,
        images: [photo("dokra-horse"), photo("dokra-owl")],
        plural: "figurines",
      },
    ])
    // The craft facet ignores its own filter: Kantha counts its one listed
    // piece, because only this craft's record keeps its sold pieces.
    // @ts-expect-error slice 41 brings the craft facet
    expect(result.facets.craft.map((value) => [value.key, value.count])).toEqual([
      ["dokra", 4],
      ["kantha", 1],
    ])
    expect(handles(craftScope({ price: ["under-1000", "1000-2999"], sort: "price_desc" }))).toEqual(
      ["dokra-owl", "dokra-turtle", "dokra-elephant"]
    )
  })

  it.skip("slice 41: keeps the sold pieces last across pages", () => {
    const listed = Array.from({ length: 24 }, (_, index) =>
      dokra(`dokra-${String(index).padStart(2, "0")}`, 1000 + index, "2026-08-01T10:00:00Z")
    )
    const sold = dokra("dokra-sold", 500, "2026-09-25T10:00:00Z", {
      batch: SEPTEMBER,
      availability: "sold_out",
    })
    const pieces = [sold, ...listed]
    const first = resolveCatalog(pieces, query({ craft: "dokra", sold: "last" }))
    expect(first).toMatchObject({ total: 25, page_count: 2 })
    expect(handles(first)).not.toContain("dokra-sold")
    const second = resolveCatalog(pieces, query({ craft: "dokra", sold: "last", page: 2 }))
    expect(handles(second)).toEqual(["dokra-sold"])
  })

  it.skip("slice 41: leaves sold pieces out of a category, a search, the shop and a craft filter without the option", () => {
    expect(handles(resolveCatalog(record, query({ category: "art" })))).toEqual([
      "kantha-saree",
      "dokra-horse",
      "dokra-owl",
    ])
    expect(resolveCatalog(record, query({ category: "art" })).total).toBe(3)
    expect(handles(resolveCatalog(record, query({ q: "dokra" })))).toEqual([
      "dokra-horse",
      "dokra-owl",
    ])
    expect(handles(resolveCatalog(record, query({ craft: "dokra" })))).toEqual([
      "dokra-horse",
      "dokra-owl",
    ])
    expect(resolveCatalog(record, query()).total).toBe(3)
  })
})

describe("batchesOf", () => {
  it.skip("slice 34: is empty when no piece has an arrival batch", () => {
    expect(batchesOf([pieces[5]!])).toEqual([])
  })
})

describe("similarTo and productDto", () => {
  it("offers the same category first, then the same craft, never itself or a sold piece", () => {
    const saree = pieces[0]!
    expect(similarTo(saree, pieces).map((similar) => similar.card.handle)).toEqual([
      "made-to-order-stole",
      "red-cushion",
    ])
    const cushion = pieces[1]!
    expect(similarTo(cushion, pieces).map((similar) => similar.card.handle)).toEqual([
      "sabai-basket",
      "indigo-saree",
      "made-to-order-stole",
    ])
  })

  it("fills the row from the craft only when the category runs out, newest first, four at most", () => {
    const ivory = pieceAt("ivory-saree", "2026-09-29T10:00:00Z")
    const row = [
      ivory,
      // The newest of all, and of the same craft, but not of the category.
      pieceAt("kantha-diary", "2026-09-28T10:00:00Z", {
        type: "Diary",
        category: "home-and-living",
      }),
      pieceAt("sold-saree", "2026-09-27T10:00:00Z", { availability: "sold_out" }),
      pieceAt("sabai-basket", "2026-09-26T10:00:00Z", {
        craft: "sabai",
        type: "Basket",
        category: "home-and-living",
      }),
      pieceAt("green-saree", "2026-09-22T10:00:00Z"),
      pieceAt("black-saree", "2026-09-21T10:00:00Z"),
      pieceAt("peach-saree", "2026-09-20T10:00:00Z"),
      pieceAt("sabai-mat", "2026-09-19T10:00:00Z", { craft: "sabai", type: "Mat" }),
    ]
    expect(similarTo(ivory, row).map((similar) => similar.card.handle)).toEqual([
      "green-saree",
      "black-saree",
      "peach-saree",
      "sabai-mat",
    ])
    const fewer = row.filter(
      (candidate) => !["peach-saree", "sabai-mat"].includes(candidate.card.handle)
    )
    expect(similarTo(ivory, fewer).map((similar) => similar.card.handle)).toEqual([
      "green-saree",
      "black-saree",
      "kantha-diary",
    ])
  })

  it.skip("slice 34: ranks each group newest first by the arrival day, as the listings do", () => {
    const saree = pieceAt("ivory-saree", "2026-09-30T10:00:00.000Z", { batch: SEPTEMBER })
    const row = [
      saree,
      pieceAt("undated-saree", "2026-09-29T10:00:00.000Z"),
      pieceAt("older-batch-saree", "2026-09-28T10:00:00.000Z", { batch: MID_SEPTEMBER }),
      pieceAt("green-saree", "2026-09-27T10:00:00.000Z", { batch: SEPTEMBER }),
      pieceAt("black-saree", "2026-09-20T10:00:00.000Z", { batch: SEPTEMBER }),
    ]
    expect(similarTo(saree, row).map((similar) => similar.card.handle)).toEqual([
      "green-saree",
      "black-saree",
      "older-batch-saree",
      "undated-saree",
    ])
  })

  it.skip("slice 34: assembles the product page from the piece and its similar cards, without sources", () => {
    const dto = productDto(pieces[2]!, pieces)
    expect(dto.product.handle).toBe("bell-metal-owl")
    expect(dto.craft.handle).toBe("dokra")
    // @ts-expect-error slice 34 brings the arrival batches
    expect(dto.batch).toEqual({ ...SEPTEMBER, note: null })
    expect(dto.similar.map((card) => card.handle)).toEqual([])
    expect(JSON.stringify(dto)).not.toContain("sources")
  })
})

describe("availabilityDto", () => {
  it.skip("slice 58: answers the variants asked about in order and leaves out those of no shown piece", () => {
    expect(
      availabilityDto(["variant_sabai-basket", "variant_unknown", "variant_indigo-saree"], pieces)
    ).toEqual({
      variants: [
        { variant_id: "variant_sabai-basket", state: "in_stock", available_quantity: 2 },
        { variant_id: "variant_indigo-saree", state: "in_stock", available_quantity: 2 },
      ],
    })
    expect(availabilityDto(["variant_sold-necklace"], pieces).variants[0]?.state).toBe("sold_out")
  })
})

describe("searchPieces", () => {
  const handlesOf = (found: readonly ShownPiece[]) => found.map((piece) => piece.card.handle)

  it.skip("slice 72: offers every shown piece newest first, a sold one among them, as the Blog's piece picker lists them (ADR-342)", () => {
    expect(handlesOf(searchPieces(pieces, {}))).toEqual([
      "indigo-saree",
      "red-cushion",
      "bell-metal-owl",
      "sabai-basket",
      "sold-necklace",
      "made-to-order-stole",
    ])
  })

  it.skip("slice 72: keeps the pieces holding every word, as a search listing matches them, sold ones too", () => {
    expect(handlesOf(searchPieces(pieces, { q: "Dhokra" }))).toEqual([
      "bell-metal-owl",
      "sold-necklace",
    ])
    expect(handlesOf(searchPieces(pieces, { q: "kantha saree" }))).toEqual(["indigo-saree"])
  })
})

// The store's own cases. Until lesson 103 the storefront worked a listing out over its cached
// stall, and these were its cases (ADR 0053, ADR 0061); the route answers them now. Each list
// below is newest first: its pieces were saved a minute apart, in that order.
type OwnOptions = Readonly<{
  title?: string
  rupees?: number
  categories?: readonly string[]
  type?: Readonly<{ key: string; label: string }> | null
  availability?: "in_stock" | "made_to_order" | "sold_out"
}>
const SAVED = Date.parse("2026-12-01T10:00:00.000Z")

function own(handle: string, newest: number, options: OwnOptions = {}): ShownPiece {
  const price = toPaise(options.rupees ?? 1000)
  const availability = options.availability ?? "in_stock"
  const savedAt = new Date(SAVED - newest * 60_000).toISOString()
  return {
    created_at: savedAt,
    card: {
      id: `prod_${handle}`,
      handle,
      title: options.title ?? handle,
      image: null,
      price_paise: price,
      stock_nature: availability === "made_to_order" ? "made_to_order" : "small_batch",
      availability,
      available_quantity: availability === "sold_out" ? 0 : 2,
      updated_at: savedAt,
    },
    type: options.type ?? null,
    categories: options.categories ?? [],
    // A piece's page parts, which no listing reads.
    craft: { handle: "kantha", name: "Kantha" },
    product: {
      handle,
      title: options.title ?? handle,
      subtitle: null,
      description: null,
      type: { slug: options.type?.key ?? "", value: options.type?.label ?? "" },
      category: null,
      images: [],
    },
    variants: [],
    facts: {
      craft_key: "kantha",
      whats_included: { items: [], excludes: [] },
      is_assorted: false,
      assorted_note: null,
      stock_nature: availability === "made_to_order" ? "made_to_order" : "small_batch",
      dispatch_days_min: null,
      dispatch_days_max: null,
      cod_eligible: true,
      returnable: true,
      making_method: null,
      loom_type: null,
      materials: [],
      specs: [],
      care_text: null,
    },
  }
}
const newestFirst = (list: readonly (readonly [string, OwnOptions])[]) =>
  list.map(([handle, options], index) => own(handle, index, options))
const cardHandles = (result: ReturnType<typeof resolveCatalog>) =>
  result.cards.map((card) => card.handle)

describe("resolveCatalog over the store's own stall", () => {
  const STALL = newestFirst(
    Array.from({ length: 73 }, (_, index) => [`piece-${index + 1}`, { rupees: 1001 + index }])
  )

  it("cuts the stall into pages of 24, newest first, and counts the pieces and the pages", () => {
    const first = resolveCatalog(STALL, query())
    expect(cardHandles(first)).toEqual(STALL.slice(0, 24).map((piece) => piece.card.handle))
    expect(first).toMatchObject({ total: 73, page: 1, page_size: 24, page_count: 4 })

    const last = resolveCatalog(STALL, query({ page: 4 }))
    expect(cardHandles(last)).toEqual(["piece-73"])
    expect(last).toMatchObject({ total: 73, page: 4, page_count: 4 })
  })

  it("answers a page past the last with no cards, and a stall with no pieces with no pages", () => {
    expect(resolveCatalog(STALL, query({ page: 5 }))).toMatchObject({
      cards: [],
      total: 73,
      page: 5,
    })
    expect(resolveCatalog([], query())).toMatchObject({
      cards: [],
      total: 0,
      page: 1,
      page_count: 0,
    })
  })

  // 60 pieces: each odd one a textile, each even one art, and piece 2 both. So 31 textiles. Piece n
  // costs ₹1,000 and n more.
  const MIXED = newestFirst(
    Array.from({ length: 60 }, (_, index) => [
      `piece-${index + 1}`,
      {
        rupees: 1001 + index,
        categories: index === 1 ? ["art", "textiles"] : index % 2 === 0 ? ["textiles"] : ["art"],
      },
    ])
  )

  it("keeps one category's pieces, newest first, and counts and pages only those", () => {
    const first = resolveCatalog(MIXED, query({ category: "textiles" }))
    expect(cardHandles(first).slice(0, 4)).toEqual(["piece-1", "piece-2", "piece-3", "piece-5"])
    expect(first).toMatchObject({ total: 31, page: 1, page_count: 2 })

    const second = resolveCatalog(MIXED, query({ category: "textiles", page: 2 }))
    expect(cardHandles(second)).toEqual([
      "piece-47",
      "piece-49",
      "piece-51",
      "piece-53",
      "piece-55",
      "piece-57",
      "piece-59",
    ])
    expect(second).toMatchObject({ total: 31, page: 2, page_count: 2 })
  })

  it("answers each piece's card, and keeps its categories and item type to itself", () => {
    const [card] = resolveCatalog(MIXED, query({ category: "textiles" })).cards

    expect(card).toEqual(MIXED[0]?.card)
    expect(Object.keys(card ?? {})).not.toContain("categories")
  })

  it("answers a category that no piece is in, or that the address made up, with no cards and no pages", () => {
    expect(resolveCatalog(MIXED, query({ category: "jewellery" }))).toMatchObject({
      cards: [],
      total: 0,
      page_count: 0,
      applied: { category: "jewellery" },
    })
  })

  // Four pieces, the newest first. Two cost the same.
  const PRICED = newestFirst([
    ["stole", { title: "Kantha stole", rupees: 2400 }],
    ["basket", { title: "Sabai basket", rupees: 950 }],
    ["horse", { title: "Dokra horse", rupees: 950 }],
    ["scroll", { title: "Pattachitra scroll", rupees: 5200 }],
  ])

  it("lists the newest first when asked, and when nobody asks", () => {
    const newest = ["stole", "basket", "horse", "scroll"]
    expect(cardHandles(resolveCatalog(PRICED, query({ sort: "newest" })))).toEqual(newest)
    expect(cardHandles(resolveCatalog([...PRICED].reverse(), query()))).toEqual(newest)
  })

  it("orders pieces saved in the same moment by handle, so a listing has one order", () => {
    const twins = [own("b-twin", 0), own("a-twin", 0), own("older", 1)]
    expect(cardHandles(resolveCatalog(twins, query()))).toEqual(["a-twin", "b-twin", "older"])
  })

  it("sorts by price both ways, and two pieces at one price by name", () => {
    expect(cardHandles(resolveCatalog(PRICED, query({ sort: "price_asc" })))).toEqual([
      "horse",
      "basket",
      "stole",
      "scroll",
    ])
    expect(cardHandles(resolveCatalog(PRICED, query({ sort: "price_desc" })))).toEqual([
      "scroll",
      "stole",
      "horse",
      "basket",
    ])
  })

  it("sorts the whole listing before it cuts a page, so page 2 goes on where page 1 ended", () => {
    // Piece n costs ₹1,000 and n more, so from the highest price down it is piece 73 to piece 1.
    const first = resolveCatalog(STALL, query({ sort: "price_desc" }))
    expect(cardHandles(first).at(0)).toBe("piece-73")
    expect(cardHandles(first).at(-1)).toBe("piece-50")

    const second = resolveCatalog(STALL, query({ sort: "price_desc", page: 2 }))
    expect(cardHandles(second).at(0)).toBe("piece-49")
    expect(second).toMatchObject({ total: 73, page: 2, page_count: 4 })
  })

  it("sorts one category's pieces alone, and leaves the list it was given as it was", () => {
    const before = MIXED.map((piece) => piece.card.handle)
    const textiles = resolveCatalog(MIXED, query({ category: "textiles", sort: "price_desc" }))

    expect(cardHandles(textiles).slice(0, 3)).toEqual(["piece-59", "piece-57", "piece-55"])
    expect(textiles).toMatchObject({ total: 31, page_count: 2 })
    expect(MIXED.map((piece) => piece.card.handle)).toEqual(before)
  })

  it("leaves a sold piece out of every listing and its counts, and keeps a made-to-order one", () => {
    const stall = newestFirst([
      ["sold-owl", { availability: "sold_out", categories: ["art"] }],
      ["owl", { categories: ["art"] }],
      ["stole", { availability: "made_to_order", categories: ["textiles"] }],
    ])
    const shop = resolveCatalog(stall, query())
    expect(cardHandles(shop)).toEqual(["owl", "stole"])
    expect(shop.total).toBe(2)
    expect(shop.facets.price.map(({ count }) => count)).toEqual([0, 2, 0, 0])
    expect(cardHandles(resolveCatalog(stall, query({ category: "art" })))).toEqual(["owl"])
  })
})

// The old store's resolver tests count the craft facet as well. These are its cases for the item
// type and price facets, over a stall of the store's own (ADR 0061).
describe("resolveCatalog's filters and facets over the store's own stall", () => {
  // Seven pieces, the newest first: five item types and a bowl with none, the four price bands,
  // three kinds of piece.
  const SAREE = { key: "saree", label: "Saree" }
  const FACETED = newestFirst([
    ["indigo-saree", { type: SAREE, rupees: 4500, categories: ["textiles"] }],
    [
      "red-cushion",
      {
        type: { key: "cushion-cover", label: "Cushion cover" },
        rupees: 850,
        categories: ["home-and-living"],
      },
    ],
    ["jamdani-saree", { type: SAREE, rupees: 950, categories: ["textiles"] }],
    [
      "kantha-stole",
      { type: { key: "stole", label: "Stole" }, rupees: 3200, categories: ["textiles"] },
    ],
    [
      "sabai-basket",
      { type: { key: "basket", label: "Basket" }, rupees: 12000, categories: ["home-and-living"] },
    ],
    [
      "bell-metal-owl",
      { type: { key: "figurine", label: "Figurine" }, rupees: 2200, categories: ["art"] },
    ],
    ["plain-bowl", { rupees: 600, categories: ["home-and-living"] }],
  ])
  const counts = (values: readonly { key: string; count: number }[]) =>
    values.map(({ key, count }) => [key, count])

  it("filters by several values of one facet at once, newest first", () => {
    expect(cardHandles(resolveCatalog(FACETED, query({ type: ["saree", "stole"] })))).toEqual([
      "indigo-saree",
      "jamdani-saree",
      "kantha-stole",
    ])
    expect(
      cardHandles(resolveCatalog(FACETED, query({ price: ["under-1000", "10000-and-over"] })))
    ).toEqual(["red-cushion", "jamdani-saree", "sabai-basket", "plain-bowl"])
  })

  it("keeps a piece only when it passes every facet, and counts and pages only those", () => {
    const result = resolveCatalog(FACETED, query({ type: "saree", price: "under-1000" }))

    expect(cardHandles(result)).toEqual(["jamdani-saree"])
    expect(result).toMatchObject({ total: 1, page_count: 1 })
    expect(result.applied).toEqual({
      category: null,
      type: ["saree"],
      price: ["under-1000"],
      sort: "newest",
    })
  })

  it("counts each facet with the other filters applied but not its own", () => {
    const sarees = resolveCatalog(FACETED, query({ type: "saree" }))
    // A ticked saree hides no other type's count.
    expect(counts(sarees.facets.type)).toEqual([
      ["saree", 2],
      ["basket", 1],
      ["cushion-cover", 1],
      ["figurine", 1],
      ["stole", 1],
    ])
    expect(counts(sarees.facets.price)).toEqual([
      ["under-1000", 1],
      ["1000-2999", 0],
      ["3000-9999", 1],
      ["10000-and-over", 0],
    ])

    const narrowed = resolveCatalog(FACETED, query({ type: "saree", price: "under-1000" }))
    expect(narrowed.facets.type).toEqual([
      { key: "saree", label: "Saree", count: 1 },
      { key: "basket", label: "Basket", count: 0 },
      { key: "cushion-cover", label: "Cushion cover", count: 1 },
      { key: "figurine", label: "Figurine", count: 0 },
      { key: "stole", label: "Stole", count: 0 },
    ])
    expect(counts(narrowed.facets.price)).toEqual(counts(sarees.facets.price))
  })

  it("keeps every value the listing holds, at zero where the other filters leave it none, and the four price bands", () => {
    // The types keep their places, most pieces first, whatever the filter.
    const dearest = resolveCatalog(FACETED, query({ price: "10000-and-over" }))
    expect(counts(dearest.facets.type)).toEqual([
      ["saree", 0],
      ["basket", 1],
      ["cushion-cover", 0],
      ["figurine", 0],
      ["stole", 0],
    ])
    expect(dearest.facets.price.map(({ label }) => label)).toEqual([
      "Under ₹1,000",
      "₹1,000 to ₹2,999",
      "₹3,000 to ₹9,999",
      "₹10,000 and over",
    ])

    // A category holds only its own values. The bowl has no item type, and its price counts.
    const home = resolveCatalog(FACETED, query({ category: "home-and-living" }))
    expect(counts(home.facets.type)).toEqual([
      ["basket", 1],
      ["cushion-cover", 1],
    ])
    expect(counts(home.facets.price)).toEqual([
      ["under-1000", 2],
      ["1000-2999", 0],
      ["3000-9999", 0],
      ["10000-and-over", 1],
    ])

    // A listing with nothing in it offers no item type, and the bands at zero.
    const empty = resolveCatalog(FACETED, query({ category: "jewellery" }))
    expect(empty.facets.type).toEqual([])
    expect(empty.facets.price.map(({ count }) => count)).toEqual([0, 0, 0, 0])
  })

  it("leaves a piece without an item type out of a type filter, and lists a value nobody holds nowhere", () => {
    expect(
      cardHandles(resolveCatalog(FACETED, query({ type: ["basket", "cushion-cover"] })))
    ).toEqual(["red-cushion", "sabai-basket"])

    const teapots = resolveCatalog(FACETED, query({ type: "teapot" }))
    expect(teapots).toMatchObject({ cards: [], total: 0, page_count: 0 })
    expect(teapots.facets.type.map(({ key }) => key)).not.toContain("teapot")
    expect(teapots.facets.price.map(({ count }) => count)).toEqual([0, 0, 0, 0])
  })
})
