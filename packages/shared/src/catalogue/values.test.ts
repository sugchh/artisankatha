import { describe, expect, it } from "vitest"

import { toPaise } from "../money"
import { MAKING_METHODS, MATERIAL_KEYS, SPEC_KEYS, STOCK_NATURES } from "../vocab/index"
import { lintClaims } from "./claims"
import { productDetailsFor, resolveFacts, type ProductDetailsInput } from "./details"
import { assertPublishable, type PublishableInput } from "./publishable"
import { BUILT_IN_VALUES, isOwnValue, listingValues, type OwnValue } from "./values"

// The listing values (ADR 0122). The seams are the ones the store reads a piece through: the facts'
// schema, the publish gate and the claim words. A value of the store's own goes in, and each must
// treat it by what it behaves as.

const own = {
  seasonal: {
    field: "stock_nature",
    key: "lval_seasonal",
    words: "Seasonal batch",
    behaves_as: "small_batch",
    retired: false,
  },
  woven_to_order: {
    field: "stock_nature",
    key: "lval_woven_to_order",
    words: "Woven to order",
    behaves_as: "made_to_order",
    retired: false,
  },
  museum: {
    field: "stock_nature",
    key: "lval_museum",
    words: "Museum piece",
    behaves_as: "one_of_a_kind",
    retired: false,
  },
  jamdani: {
    field: "making_method",
    key: "lval_jamdani",
    words: "Jamdani woven",
    behaves_as: "handwoven",
    retired: false,
  },
  block_printed: {
    field: "making_method",
    key: "lval_block_printed",
    words: "Block printed",
    behaves_as: "by_hand",
    retired: false,
  },
  machine: {
    field: "making_method",
    key: "lval_machine",
    words: "Machine embroidered",
    behaves_as: "not_by_hand",
    retired: false,
  },
  shola: {
    field: "material",
    key: "lval_shola",
    words: "shola pith",
    claims: [],
    retired: false,
  },
  eri: { field: "material", key: "lval_eri", words: "eri silk", claims: ["silk"], retired: false },
  depth: {
    field: "spec",
    key: "lval_depth",
    words: "Depth",
    unit: "cm",
    is_size: true,
    retired: false,
  },
  motif: {
    field: "spec",
    key: "lval_motif",
    words: "Motif",
    unit: null,
    is_size: false,
    retired: false,
  },
} as const satisfies Record<string, OwnValue>

const values = listingValues(Object.values(own))
const schema = productDetailsFor(values)

/** The facts of a piece that passes the gate, with these changes. */
const facts = (change: ProductDetailsInput = {}) =>
  schema.parse({
    craft_key: "kantha",
    state_code: "in-wb",
    district: "Birbhum",
    whats_included: { items: [{ quantity: 1, item: "stole" }], excludes: [] },
    stock_nature: "small_batch",
    dispatch_days_min: 1,
    dispatch_days_max: 2,
    materials: ["cotton"],
    specs: [{ key: "length", value: "200", unit: "cm" }],
    gst_rate_class: "apparel_threshold",
    image_notes: [
      {
        image_id: "img_1",
        alt: "The stole, spread out",
        shot_type: "hero",
        is_actual_piece: true,
        source: "operator_photo",
        licence: null,
        credit: null,
      },
    ],
    ...change,
  })

/** The gate's blockers for a piece with these facts, its description and how many it has in stock. */
function blockers(change: ProductDetailsInput, { description = "A stole.", stocked = 3 } = {}) {
  const input: PublishableInput = {
    product: {
      status: "published",
      handle: "kantha-stole",
      title: "Kantha stole",
      subtitle: null,
      description,
      hs_code: "6214",
      type: { value: "Stole", sku_code: "STO" },
      categories: [{ id: "pcat_textiles", is_active: true }],
      images: [{ id: "img_1" }],
      sales_channel_ids: ["sc_storefront"],
      shipping_profile_id: "sp_default",
      collection: null,
      variants: [
        {
          id: "variant_1",
          sku: "KANTHA-STO-001",
          price_paise: toPaise(5190),
          manage_inventory: true,
          allow_backorder: false,
          weight: 400,
          length: 30,
          height: 5,
          width: 20,
          inventory_items: [
            {
              required_quantity: 1,
              levels: [{ location_id: "sloc_warehouse", stocked_quantity: stocked }],
            },
          ],
        },
      ],
    },
    details: facts(change),
    context: {
      storefront_sales_channel_id: "sc_storefront",
      warehouse_id: "sloc_warehouse",
      listing_values: values,
    },
  }
  return assertPublishable(input).blockers.map((blocker) => blocker.code)
}

describe("the built-in values", () => {
  it("give every key of the store's lists its words, first and in the lists' order", () => {
    expect([...BUILT_IN_VALUES.stock_nature.keys()]).toEqual([...STOCK_NATURES])
    expect([...BUILT_IN_VALUES.making_method.keys()]).toEqual([...MAKING_METHODS])
    expect([...BUILT_IN_VALUES.material.keys()]).toEqual([...MATERIAL_KEYS])
    expect([...BUILT_IN_VALUES.spec.keys()]).toEqual([...SPEC_KEYS])
    expect(BUILT_IN_VALUES.stock_nature.get("one_of_a_kind")?.words).toBe("One of a kind")
    expect(BUILT_IN_VALUES.making_method.get("lost_wax_cast")?.words).toBe("Lost-wax cast")
    expect(BUILT_IN_VALUES.material.get("sabai_grass")?.words).toBe("sabai grass")
    expect(BUILT_IN_VALUES.spec.get("dye")?.words).toBe("Dyes")
  })

  it("come before the store's own, which a key tells apart", () => {
    expect([...values.material.keys()].slice(-2)).toEqual(["lval_shola", "lval_eri"])
    expect(isOwnValue("lval_shola")).toBe(true)
    expect(isOwnValue("cotton")).toBe(false)
  })
})

describe("the facts' schema with values of the store's own", () => {
  it("takes each one the store has, a retired one too, and refuses any other by its field", () => {
    const named = {
      stock_nature: "lval_seasonal",
      making_method: "lval_block_printed",
      materials: ["cotton", "lval_shola"],
      specs: [{ key: "lval_depth", value: "12", unit: "cm" }],
    } satisfies ProductDetailsInput
    expect(facts(named)).toMatchObject(named)

    const retired = listingValues([{ ...own.seasonal, retired: true }])
    const onRetired = { stock_nature: "lval_seasonal" } as const
    expect(productDetailsFor(retired).parse(onRetired)).toMatchObject(onRetired)

    const refused = productDetailsFor(BUILT_IN_VALUES).safeParse(named)
    expect(
      refused.error?.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    ).toEqual([
      "stock_nature: not a stock_nature the store has",
      "making_method: not a making_method the store has",
      "materials.1: not a material the store has",
      "specs.0.key: not a spec the store has",
    ])
  })

  it("saves a nature that behaves as made to order with no cash and no returns", () => {
    const ordered = facts({ stock_nature: "lval_woven_to_order" })
    expect(ordered).toMatchObject({ cod_eligible: false, returnable: false })
    const seasonal = facts({ stock_nature: "lval_seasonal" })
    expect(seasonal).toMatchObject({ cod_eligible: true, returnable: true })
  })

  it("keeps the loom of a method woven by hand, and of no other", () => {
    const loomOf = (making_method: ProductDetailsInput["making_method"]) =>
      facts({ making_method, loom_type: "pit" }).loom_type
    expect(loomOf("lval_jamdani")).toBe("pit")
    expect(loomOf("lval_block_printed")).toBeNull()
  })

  it("looks each key up, for a reader that asks what a value does", () => {
    const details = facts({
      stock_nature: "lval_seasonal",
      materials: ["cotton", "lval_shola"],
      specs: [{ key: "lval_depth", value: "12", unit: "cm" }],
    })
    expect(resolveFacts(details, values)).toMatchObject({
      stock_nature: own.seasonal,
      making_method: null,
      materials: [{ words: "cotton" }, { words: "shola pith" }],
      specs: [{ spec: { words: "Depth" }, value: "12", unit: "cm" }],
    })
  })
})

describe("the publish gate with values of the store's own", () => {
  it("shows a piece whose every value is the store's own", () => {
    expect(
      blockers({
        stock_nature: "lval_seasonal",
        making_method: "lval_block_printed",
        materials: ["lval_shola"],
        specs: [{ key: "lval_depth", value: "12", unit: "cm" }],
      })
    ).toEqual([])
  })

  it("keeps each stock nature to the rules of what it behaves as", () => {
    expect(blockers({ stock_nature: "lval_museum" }, { stocked: 2 })).toEqual([
      "one_of_a_kind_overstocked",
    ])
    expect(
      blockers({
        stock_nature: "lval_woven_to_order",
        dispatch_days_min: null,
        dispatch_days_max: null,
      })
    ).toEqual(["made_to_order_dispatch_days_missing"])
  })

  it("asks a method woven by hand for its loom", () => {
    expect(blockers({ making_method: "lval_jamdani" })).toEqual(["loom_type_missing"])
    expect(blockers({ making_method: "lval_jamdani", loom_type: "pit" })).toEqual([])
  })

  it("counts a spec as the size only when it is one, with its unit", () => {
    const sizedBy = (key: "lval_depth" | "lval_motif", unit?: string) =>
      blockers({ specs: [unit ? { key, value: "12", unit } : { key, value: "12" }] })
    expect(sizedBy("lval_depth", "cm")).toEqual([])
    expect(sizedBy("lval_depth")).toEqual(["size_spec_missing"])
    expect(sizedBy("lval_motif", "cm")).toEqual(["size_spec_missing"])
  })

  it("reads a description's claims through them", () => {
    expect(
      blockers({ making_method: "lval_block_printed" }, { description: "A handmade stole." })
    ).toEqual([])
    expect(
      blockers({ making_method: "lval_machine" }, { description: "A handmade stole." })
    ).toEqual(["claim_unsupported"])
  })
})

describe("the claim words with values of the store's own", () => {
  const claims = (text: string, change: ProductDetailsInput) =>
    lintClaims(text, resolveFacts(facts(change), values)).map((finding) => finding.word)

  it("let a method made by hand say handmade, and only the built-in one its own process", () => {
    expect(claims("Handmade.", { making_method: "lval_block_printed" })).toEqual([])
    expect(claims("Handmade.", { making_method: "lval_machine" })).toEqual(["Handmade"])
    expect(claims("Hand block printed.", { making_method: "lval_block_printed" })).toEqual([
      "Hand block printed",
    ])
  })

  it("let a method woven by hand say handwoven and handloom once the loom is recorded", () => {
    const text = "A handwoven, handloom stole."
    expect(claims(text, { making_method: "lval_jamdani", loom_type: "pit" })).toEqual([])
    expect(claims(text, { making_method: "lval_jamdani" })).toEqual(["handwoven", "handloom"])
  })

  it("let a material say only the words it stands behind", () => {
    expect(claims("Silk and cotton.", { materials: ["lval_eri"] })).toEqual(["cotton"])
    expect(claims("Silk.", { materials: ["lval_shola"] })).toEqual(["Silk"])
  })
})
