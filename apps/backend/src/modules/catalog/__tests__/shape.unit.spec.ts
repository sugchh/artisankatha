import {
  BUILT_IN_VALUES,
  CatalogQuery,
  listingValues,
  type CatalogQueryInput,
} from "@artisankatha/shared"

import { productDto, resolveCatalog as resolve } from "../resolver"
import { NOTHING_SOLD } from "../sales"
import {
  toPiece,
  toShownPiece,
  type CatalogContext,
  type ProductRow,
  type ShownPiece,
} from "../shape"

// The shaper over product rows as Query returns them, with `created_at` a
// Date: the shown piece keeps it as ISO 8601 to the millisecond, so `newest`
// is creation order within one arrival day, in the listings and in the
// similar pieces (ADR-88). The seed creates several pieces within one second,
// and the rows below are the seeded sarees of the CI stack on 2026-09-29.

// The old store's file. The store counts a piece's stock with Medusa's getVariantAvailability
// (ADR 0110), so the context carries that count, and shown() below reads it from the row's levels.
// A saved fact is the owner's word (ADR 0112), so the rows' sources are gone.

const CHANNEL = "sc_storefront"
const WAREHOUSE = "sloc_warehouse"

const context: CatalogContext = {
  storefront_sales_channel_id: CHANNEL,
  warehouse_id: WAREHOUSE,
  listing_values: BUILT_IN_VALUES,
  stock: {},
}

/** The stock Medusa's getVariantAvailability would count for a row: its levels at the studio. */
function stockOf(candidate: ProductRow): CatalogContext["stock"] {
  return Object.fromEntries(
    (candidate.variants ?? []).map((variant) => {
      const levels = (variant as unknown as StockedVariant).inventory_items.flatMap(
        (item) => item.inventory.location_levels
      )
      const level = levels.find((one) => one.location_id === WAREHOUSE)
      return [variant!.id, level ? level.stocked_quantity - level.reserved_quantity : 0]
    })
  )
}
type StockedVariant = Readonly<{
  inventory_items: readonly Readonly<{
    inventory: Readonly<{
      location_levels: readonly Readonly<{
        location_id: string
        stocked_quantity: number
        reserved_quantity: number
      }>[]
    }>
  }>[]
}>

// A Kantha saree that passes every rule of the gate, created at `createdAt`.
function row(handle: string, createdAt: Date, number: number): ProductRow {
  const imageId = `img_${handle}`
  return {
    id: `prod_${handle}`,
    handle,
    title: handle.replace(/-/g, " "),
    subtitle: null,
    description: "A saree with a floral border.",
    status: "published",
    hs_code: "5208",
    created_at: createdAt,
    updated_at: createdAt,
    type: { id: "ptyp_saree", value: "Saree", metadata: { v: 1, sku_code: "SAR" } },
    collection: null,
    categories: [
      {
        id: "pcat_textiles",
        name: "Textiles",
        handle: "textiles",
        is_active: true,
        is_internal: false,
        rank: 0,
      },
    ],
    images: [{ id: imageId, url: `https://media.example/${handle}-1.webp`, rank: 0 }],
    sales_channels: [{ id: CHANNEL }],
    shipping_profile: { id: "sp_default" },
    product_details: {
      updated_at: createdAt,
      craft_key: "kantha",
      state_code: "in-wb",
      district: "Birbhum",
      whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: [] },
      stock_nature: "small_batch",
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      materials: ["cotton"],
      specs: [{ key: "saree_length", value: "5.5", unit: "m" }],
      gst_rate_class: "apparel_threshold",
      image_notes: [
        {
          image_id: imageId,
          alt: "The saree spread out in daylight",
          shot_type: "hero",
          is_actual_piece: true,
          source: "operator_photo",
          licence: "Owner's own photograph",
          credit: null,
        },
      ],
    },
    variants: [
      {
        id: `variant_${handle}`,
        title: "One size",
        sku: `KANTHA-SAR-${String(number).padStart(3, "0")}`,
        manage_inventory: true,
        allow_backorder: false,
        weight: 400,
        length: 30,
        height: 5,
        width: 20,
        options: [{ value: "One size", option: { title: "Size" } }],
        calculated_price: { calculated_amount: 3200 },
        inventory_items: [
          {
            required_quantity: 1,
            inventory: {
              id: `iitem_${handle}`,
              location_levels: [
                { location_id: WAREHOUSE, stocked_quantity: 3, reserved_quantity: 0 },
              ],
            },
          },
        ],
      },
    ],
  } as unknown as ProductRow
}

// A row that fails the gate names its blockers, so a broken fixture says why.
function shown(candidate: ProductRow): ShownPiece {
  const stocked = { ...context, stock: stockOf(candidate) }
  const piece = toPiece(candidate, stocked)
  const result = toShownPiece(piece, stocked)
  if (!result) {
    const codes = piece.readiness.blockers.map((blocker) => blocker.code)
    throw new Error(`${candidate.handle} is not shown: ${codes.join(", ")}`)
  }
  return result
}

const seeded = [
  row("yellow-floral-stripe-saree", new Date("2026-09-29T14:58:57.412Z"), 1),
  row("cream-multicolour-floral-saree", new Date("2026-09-29T14:58:58.050Z"), 2),
  row("peach-teal-floral-saree", new Date("2026-09-29T14:58:58.926Z"), 3),
  row("purple-white-floral-saree", new Date("2026-09-29T14:58:59.015Z"), 4),
  row("teal-magenta-floral-vine-saree", new Date("2026-09-29T14:58:59.108Z"), 5),
  row("vermilion-floral-band-saree", new Date("2026-09-29T14:58:59.201Z"), 6),
].map(shown)

const newestFirst = [
  "vermilion-floral-band-saree",
  "teal-magenta-floral-vine-saree",
  "purple-white-floral-saree",
  "peach-teal-floral-saree",
  "cream-multicolour-floral-saree",
  "yellow-floral-stripe-saree",
]

describe("toShownPiece", () => {
  it("keeps the creation time Query returns as a Date as ISO 8601 to the millisecond", () => {
    expect(seeded.at(-1)?.created_at).toBe("2026-09-29T14:58:59.201Z")
  })

  // The sitemap's lastModified (04 E.9): a piece's page changes when the
  // operator edits the product (title, description, photographs) or saves
  // its listing details (the facts), so the card carries the later of the
  // two rows' updated_at.
  function edited(product: string, details: string): ProductRow {
    const saree = row("vermilion-floral-band-saree", new Date("2026-09-29T14:58:59.201Z"), 6)
    return {
      ...saree,
      updated_at: new Date(product),
      product_details: { ...saree.product_details!, updated_at: new Date(details) },
    } as unknown as ProductRow
  }

  it("dates the card by its details' save when that came after the product's edit", () => {
    const piece = shown(edited("2026-09-29T14:58:59.201Z", "2026-09-30T08:15:00.120Z"))
    expect(piece.card.updated_at).toBe("2026-09-30T08:15:00.120Z")
  })

  it("dates the card by the product's edit when that came after the details' save", () => {
    const piece = shown(edited("2026-10-01T05:30:00.007Z", "2026-09-30T08:15:00.120Z"))
    expect(piece.card.updated_at).toBe("2026-10-01T05:30:00.007Z")
  })
})

// The two-variant saree of issue #23 with its variants in the order Query
// returned them, which nothing orders (issue #161): the gate, the checklist,
// `seed-preview` and the product page read a piece's variants from here.

type SareeVariant = Readonly<{ sku: string; title: string; variant_rank: number; created_at: Date }>

function twoVariantSaree(variants: readonly SareeVariant[]): ProductRow {
  const saree = row("yellow-floral-stripe-saree", new Date("2026-09-29T14:58:57.400Z"), 17)
  const [template] = saree.variants ?? []
  return {
    ...saree,
    variants: variants.map((variant) => ({
      ...template,
      ...variant,
      id: `variant_${variant.sku}`,
      options: [{ value: variant.title, option: { title: "Blouse piece" } }],
    })),
  } as unknown as ProductRow
}

const notIncluded = { sku: "KANTHA-SAR-017", title: "Not included" }
const included = { sku: "KANTHA-SAR-018", title: "Included" }

function orderOf(candidate: ProductRow) {
  const piece = toPiece(candidate, context)
  return {
    input: piece.input.product.variants.map((variant) => variant.sku),
    row: (piece.row.variants ?? []).map((variant) => variant?.sku),
    shown: toShownPiece(piece, context)?.variants.map((variant) => variant.title),
  }
}

describe("a piece's variants", () => {
  it("read in the order Admin ranks them, whatever order Query returns them in", () => {
    const saree = twoVariantSaree([
      { ...included, variant_rank: 1, created_at: new Date("2026-09-29T14:58:57.412Z") },
      { ...notIncluded, variant_rank: 0, created_at: new Date("2026-09-29T14:58:57.413Z") },
    ])
    expect(orderOf(saree)).toEqual({
      input: ["KANTHA-SAR-017", "KANTHA-SAR-018"],
      row: ["KANTHA-SAR-017", "KANTHA-SAR-018"],
      shown: ["Not included", "Included"],
    })
  })

  it("read in creation order when their ranks tie, as the dev database held the saree's on 2026-09-29", () => {
    const saree = twoVariantSaree([
      { ...included, variant_rank: 0, created_at: new Date("2026-09-29T14:58:57.413Z") },
      { ...notIncluded, variant_rank: 0, created_at: new Date("2026-09-29T14:58:57.412Z") },
    ])
    expect(orderOf(saree)).toEqual({
      input: ["KANTHA-SAR-017", "KANTHA-SAR-018"],
      row: ["KANTHA-SAR-017", "KANTHA-SAR-018"],
      shown: ["Not included", "Included"],
    })
  })

  it("read by id when their ranks tie and they were created in the same millisecond", () => {
    const createdAt = new Date("2026-09-29T14:58:57.412Z")
    const saree = twoVariantSaree([
      { ...included, variant_rank: 0, created_at: createdAt },
      { ...notIncluded, variant_rank: 0, created_at: createdAt },
    ])
    expect(orderOf(saree).row).toEqual(["KANTHA-SAR-017", "KANTHA-SAR-018"])
  })
})

/** The old cases ask of the pieces alone, as a stall that has sold nothing. */
const resolveCatalog = (pieces: readonly ShownPiece[], query: CatalogQueryInput) =>
  resolve({ pieces: [...pieces], sold: NOTHING_SOLD }, query)

describe("newest first over shaped pieces", () => {
  it("lists pieces created within one second in creation order, not by handle", () => {
    const result = resolveCatalog(seeded, CatalogQuery.parse({}))
    expect(result.cards.map((card) => card.handle)).toEqual(newestFirst)
  })

  it("offers the similar pieces in creation order, not by handle", () => {
    const yellow = seeded[0]!
    expect(productDto(yellow, seeded).similar.map((card) => card.handle)).toEqual(
      newestFirst.slice(0, 4)
    )
  })

  it("lists pieces created on different days by time, not by the name of the weekday", () => {
    const pieces = [
      row("wednesday-saree", new Date("2026-09-30T06:00:00.000Z"), 1),
      row("thursday-saree", new Date("2026-10-01T06:00:00.000Z"), 2),
    ].map(shown)
    const result = resolveCatalog(pieces, CatalogQuery.parse({}))
    expect(result.cards.map((card) => card.handle)).toEqual(["thursday-saree", "wednesday-saree"])
  })
})

describe("availability with other shoppers' holds", () => {
  const stole = row("kantha-stole-indigo", new Date("2026-09-29T15:00:00.000Z"), 7)
  const held = (holds: Record<string, number>) => {
    // @ts-expect-error slice 58 brings the payment holds
    const piece = toPiece(stole, { ...context, holds })
    // @ts-expect-error slice 58 brings the payment holds
    const result = toShownPiece(piece, { ...context, holds })
    if (!result) throw new Error("the stole is not shown")
    return result
  }

  it.skip("slice 58: reads stock alone when no holds are passed, as the cached catalogue does", () => {
    const [variant] = shown(stole).variants
    expect(variant).toMatchObject({ availability: "in_stock", available_quantity: 3 })
  })

  it.skip("slice 58: subtracts the units other shoppers hold and is temporarily reserved when they take the last one", () => {
    const [partly] = held({ "iitem_kantha-stole-indigo": 2 }).variants
    expect(partly).toMatchObject({ availability: "in_stock", available_quantity: 1 })

    const piece = held({ "iitem_kantha-stole-indigo": 3 })
    expect(piece.variants[0]).toMatchObject({
      availability: "temporarily_reserved",
      available_quantity: 0,
    })
    expect(piece.card).toMatchObject({
      availability: "temporarily_reserved",
      available_quantity: 0,
    })
  })

  it.skip("slice 58: is sold out, not reserved, when stock itself is gone, and ignores holds on other items", () => {
    const sold = {
      ...stole,
      variants: [
        {
          ...stole.variants?.[0],
          inventory_items: [
            {
              required_quantity: 1,
              inventory: {
                id: "iitem_kantha-stole-indigo",
                location_levels: [
                  { location_id: WAREHOUSE, stocked_quantity: 1, reserved_quantity: 1 },
                ],
              },
            },
          ],
        },
      ],
    } as unknown as ProductRow
    const piece = toShownPiece(
      // @ts-expect-error slice 58 brings the payment holds
      toPiece(sold, { ...context, holds: { "iitem_kantha-stole-indigo": 1 } }),
      // @ts-expect-error slice 58 brings the payment holds
      { ...context, holds: { "iitem_kantha-stole-indigo": 1 } }
    )
    expect(piece?.variants[0]).toMatchObject({ availability: "sold_out", available_quantity: 0 })

    const [other] = held({ iitem_other: 5 }).variants
    expect(other).toMatchObject({ availability: "in_stock", available_quantity: 3 })
  })
})

// The store's own cases for the shaper with the publish gate (ADR 0110, ADR 0114): the card a
// listing draws and the parts of a piece's page, read from the product, its facts and the stock
// Medusa counts in the storefront's channel, for a piece the gate lets through, and nothing for one
// it holds back.
describe("toShownPiece with the publish gate", () => {
  type Variant = NonNullable<NonNullable<ProductRow["variants"]>[number]>
  const variant = (id: string, rupees: number | null, extra: Partial<Variant> = {}): Variant => ({
    id,
    title: id === "variant_large" ? "Large" : "Small",
    sku: id === "variant_large" ? "SABAI-BSK-001" : "SABAI-BSK-002",
    manage_inventory: true,
    allow_backorder: false,
    weight: 600,
    length: 30,
    height: 20,
    width: 30,
    options: [{ value: id === "variant_large" ? "Large" : "Small", option: { title: "Size" } }],
    calculated_price: { calculated_amount: rupees },
    inventory_items: [
      {
        required_quantity: 1,
        inventory: { location_levels: [{ location_id: WAREHOUSE, stocked_quantity: 2 }] },
      },
    ],
    ...extra,
  })
  const facts = {
    updated_at: "2026-12-01T10:00:00.000Z",
    craft_key: "sabai",
    state_code: "in-wb",
    district: "Jhargram",
    whats_included: { items: [{ quantity: 1, item: "basket" }], excludes: [] },
    stock_nature: "small_batch",
    materials: ["sabai_grass"],
    specs: [{ key: "diameter", value: "20", unit: "cm" }],
    gst_rate_class: "flat_5",
    image_notes: [
      {
        image_id: "img_basket_1",
        alt: "The basket from the front",
        shot_type: "hero",
        is_actual_piece: true,
        source: "operator_photo",
        licence: null,
        credit: null,
      },
      {
        image_id: "img_basket_2",
        alt: "The weave up close",
        shot_type: "detail",
        is_actual_piece: true,
        source: "operator_photo",
        licence: null,
        credit: null,
      },
    ],
  }
  const basket = (extra: Partial<ProductRow> = {}): ProductRow => ({
    id: "prod_basket",
    handle: "sabai-basket",
    title: "Sabai basket",
    status: "published",
    hs_code: "4602",
    created_at: new Date("2026-12-01T10:00:00.000Z"),
    updated_at: new Date("2026-12-01T10:00:00.000Z"),
    type: { value: "Storage basket", metadata: { v: 1, sku_code: "BSK" } },
    categories: [
      {
        id: "pcat_home",
        name: "Home and living",
        handle: "home-and-living",
        rank: 1,
        is_active: true,
        is_internal: false,
      },
      {
        id: "pcat_staff",
        name: "Staff picks",
        handle: "staff-picks",
        rank: 0,
        is_active: true,
        is_internal: true,
      },
      {
        id: "pcat_old",
        name: "Old stock",
        handle: "old-stock",
        rank: 2,
        is_active: false,
        is_internal: false,
      },
      {
        id: "pcat_gifts",
        name: "Gifts",
        handle: "gifts",
        rank: 0,
        is_active: true,
        is_internal: false,
      },
    ],
    // Admin ranks the close-up first; the hero comes first by what it shows.
    images: [
      { id: "img_basket_2", url: "https://media.example/basket-2.webp", rank: 0 },
      { id: "img_basket_1", url: "https://media.example/basket-1.webp", rank: 1 },
    ],
    sales_channels: [{ id: CHANNEL }],
    shipping_profile: { id: "sp_default" },
    product_details: facts,
    variants: [variant("variant_large", 1450), variant("variant_small", 950)],
    ...extra,
  })
  const stocked = (stock: CatalogContext["stock"]) => ({ ...context, stock })
  const BOTH = { variant_large: 2, variant_small: 1 }
  const shape = (row: ProductRow, stock: CatalogContext["stock"] = BOTH) =>
    toShownPiece(toPiece(row, stocked(stock)), stocked(stock))

  it("draws the card from the title, the craft and district, the hero photograph with its note's words, and the lowest price", () => {
    expect(shape(basket())?.card).toEqual({
      id: "prod_basket",
      handle: "sabai-basket",
      title: "Sabai basket",
      craft: { handle: "sabai", name: "Sabai" },
      district: "Jhargram",
      image: { url: "https://media.example/basket-1.webp", alt: "The basket from the front" },
      price_paise: 95000,
      stock_nature: "small_batch",
      is_assorted: false,
      availability: "in_stock",
      available_quantity: 3,
      arrived_on: null,
      updated_at: "2026-12-01T10:00:00.000Z",
    })
  })

  it("reads a piece's arrival batch from its collection, and none from a collection with no day", () => {
    const batch = { handle: "arrived-sabai", title: "Sabai" }
    const dated = shape(
      basket({ collection: { ...batch, metadata: { v: 1, arrived_on: "2026-12-02" } } })
    )
    expect(dated?.batch).toEqual({ ...batch, arrived_on: "2026-12-02", note: null })
    expect(dated?.card.arrived_on).toBe("2026-12-02")
    const undated = toPiece(basket({ collection: { ...batch, metadata: null } }), context)
    expect(undated.readiness.warnings.map((warning) => warning.code)).toContain(
      "arrival_batch_malformed"
    )
    expect(shape(basket({ collection: { ...batch, metadata: null } }))?.batch).toBeNull()
  })

  it("gives the piece's page its photographs by what they show, its variants and its facts", () => {
    const piece = shape(basket())

    expect(piece?.product.images.map((image) => [image.id, image.alt])).toEqual([
      ["img_basket_1", "The basket from the front"],
      ["img_basket_2", "The weave up close"],
    ])
    expect(piece?.product.category).toEqual({ handle: "gifts", name: "Gifts" })
    expect(
      piece?.variants.map((one) => [one.sku, one.price_paise, one.available_quantity])
    ).toEqual([
      ["SABAI-BSK-001", 145000, 2],
      ["SABAI-BSK-002", 95000, 1],
    ])
    expect(piece?.variants[0]?.options).toEqual([{ title: "Size", value: "Large" }])
    expect(piece?.facts).toMatchObject({
      craft_key: "sabai",
      state_code: "in-wb",
      state_name: "West Bengal",
      district: "Jhargram",
      cluster: null,
      materials: ["sabai grass"],
    })
  })

  it("gives the page every fact in words, and a stock nature of the store's own what it behaves as", () => {
    const listing_values = listingValues([
      {
        field: "stock_nature",
        key: "lval_seasonal",
        words: "Seasonal batch",
        behaves_as: "small_batch",
        retired: false,
      },
      { field: "material", key: "lval_shola", words: "shola pith", claims: [], retired: true },
    ])
    const context = { ...stocked(BOTH), listing_values }
    const factsOf = (change: object) =>
      toShownPiece(toPiece(basket({ product_details: { ...facts, ...change } }), context), context)
        ?.facts
    expect(
      factsOf({
        stock_nature: "lval_seasonal",
        making_method: "hand_plaited",
        materials: ["sabai_grass", "lval_shola"],
      })
    ).toMatchObject({
      stock_nature: "small_batch",
      stock_nature_words: "Seasonal batch",
      making_method: "Hand plaited",
      materials: ["sabai grass", "shola pith"],
      specs: [{ term: "Diameter", value: "20", unit: "cm" }],
    })
    // A built-in nature has no words of its own, and "other" says nothing of how a piece was made.
    expect(factsOf({ making_method: "other" })).toMatchObject({
      stock_nature_words: null,
      making_method: null,
    })
    // A piece that names a value the store doesn't have is hidden.
    expect(factsOf({ stock_nature: "lval_gone" })).toBeUndefined()
  })

  it("names the village or cluster on the piece's page when the operator knows it", () => {
    const piece = shape(basket({ product_details: { ...facts, cluster: "Nayagram" } }))
    expect(piece?.facts.cluster).toBe("Nayagram")
  })

  it("keeps the public categories in Admin's order, and keys the item type by its name, with its plural from its metadata", () => {
    const piece = shape(basket())

    expect(piece?.categories).toEqual(["gifts", "home-and-living"])
    expect(piece?.type).toEqual({ key: "storage-basket", label: "Storage basket", plural: null })
    const counted = { v: 1, sku_code: "BSK", plural: "storage baskets" }
    expect(shape(basket({ type: { value: "Storage basket", metadata: counted } }))?.type).toEqual({
      key: "storage-basket",
      label: "Storage basket",
      plural: "storage baskets",
    })
    const unnamed = basket({ type: { value: "—", metadata: { v: 1, sku_code: "BSK" } } })
    expect(shape(unnamed)?.type).toBeNull()
  })

  it("shows no piece the gate holds back: outside the storefront's channel, without a price, a type, a district, a handle its page can open, or published", () => {
    const held = [
      basket({ sales_channels: [{ id: "sc_wholesale" }] }),
      basket({ sales_channels: null }),
      basket({ variants: [variant("variant_large", null)] }),
      basket({ type: null }),
      basket({ product_details: { ...facts, district: null } }),
      basket({ handle: "a".repeat(101) }),
      basket({ handle: "सबाई-टोकरी" }),
      basket({ handle: "Sabai-Basket" }),
      basket({ status: "draft" }),
    ]
    expect(held.map((row) => shape(row))).toEqual(held.map(() => null))
    expect(shape(basket({ handle: "a".repeat(100) }))).not.toBeNull()
  })

  it("is sold out when the stall can sell none, and made to order when its facts say so", () => {
    expect(shape(basket(), { variant_large: 0, variant_small: 0 })?.card).toMatchObject({
      availability: "sold_out",
      available_quantity: 0,
    })
    expect(shape(basket(), { variant_large: -1, variant_small: 0 })?.card).toMatchObject({
      availability: "sold_out",
      available_quantity: 0,
    })

    const madeToOrder = basket({
      product_details: {
        ...facts,
        stock_nature: "made_to_order",
        dispatch_days_min: 21,
        dispatch_days_max: 28,
        updated_at: "2026-12-02T08:00:00.000Z",
      },
    })
    expect(shape(madeToOrder)?.card).toMatchObject({
      stock_nature: "made_to_order",
      availability: "made_to_order",
      available_quantity: 3,
      updated_at: "2026-12-02T08:00:00.000Z",
    })
  })

  it("hides a piece whose stock isn't managed or that takes orders past it, and states no count when Medusa's count is lost", () => {
    const unmanaged = basket({
      variants: [
        variant("variant_large", 1450, { manage_inventory: false }),
        variant("variant_small", 950),
      ],
    })
    expect(shape(unmanaged)).toBeNull()
    const backordered = basket({
      variants: [variant("variant_small", 950, { allow_backorder: true })],
    })
    expect(shape(backordered)).toBeNull()

    // Medusa answers null for a variant whose count it lost: the piece can be sold, with no count.
    expect(shape(basket(), { variant_large: null, variant_small: 1 })?.card).toMatchObject({
      availability: "in_stock",
      available_quantity: null,
    })
  })

  it("hides a piece whose facts row the shared schema refuses, and its readiness names the problem", () => {
    const odd = basket({ product_details: { ...facts, stock_nature: "rented" } })
    const piece = toPiece(odd, stocked(BOTH))

    expect(toShownPiece(piece, stocked(BOTH))).toBeNull()
    expect(piece.readiness.blockers.map((blocker) => blocker.code)).toContain("details_malformed")
    expect(piece.readiness.blockers[0]?.message).toContain("stock_nature")
  })
})
