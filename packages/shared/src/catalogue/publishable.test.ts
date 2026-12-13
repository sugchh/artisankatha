import { describe, expect, it } from "vitest"

import { toPaise } from "../money"
import { ProductDetailsV1, type ProductDetails, type ProductDetailsInput } from "./details"
import {
  READINESS_HEADINGS,
  assertPublishable,
  type PublishableInput,
  type PublishableProduct,
} from "./publishable"

// The old store's publishable.test.ts. The seam is the pure gate: a shaped product and its facts
// in, the blockers, warnings and verdict out. The fixture is a piece that passes every rule; each
// test breaks one rule and expects its blocker by code.
//
// A saved fact is the owner's word (ADR 0112), so the gate reads values alone. The old cases of
// sources, of a demo fact and of isSourced are gone, and so are the warnings for care and a making
// method nobody confirmed. A case that also reads the place a piece comes from (slice 41), its GST
// rate class (slice 35) or its arrival batch (slice 34) waits for that slice, and a case of the
// store's own covers the rest of it now. The fixture still names the place and the GST rate class:
// the schema drops a key it doesn't hold yet, and keeps them once their slices add them.

const CHANNEL = "sc_storefront"
const WAREHOUSE = "sloc_warehouse"
const level = (location_id: string, stocked_quantity: number) => ({
  location_id,
  stocked_quantity,
})

function details(overrides: Partial<ProductDetailsInput> = {}): ProductDetails {
  return ProductDetailsV1.parse({
    craft_key: "kantha",
    state_code: "in-wb",
    district: "Birbhum",
    whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: ["blouse piece"] },
    stock_nature: "small_batch",
    dispatch_days_min: 1,
    dispatch_days_max: 2,
    materials: ["cotton"],
    specs: [{ key: "saree_length", value: "5.5", unit: "m" }],
    gst_rate_class: "apparel_threshold",
    image_notes: [
      {
        image_id: "img_1",
        alt: "Indigo Kantha saree, spread out",
        shot_type: "hero",
        is_actual_piece: true,
        source: "operator_photo",
        licence: "Owner's own photograph",
        credit: null,
      },
    ],
    ...overrides,
  })
}

function product(overrides: Partial<PublishableProduct> = {}): PublishableProduct {
  return {
    status: "published",
    handle: "indigo-kantha-saree",
    title: "Indigo Kantha saree",
    subtitle: null,
    description: "An indigo saree with running stitch.",
    hs_code: "5208",
    type: { value: "Saree", sku_code: "SAR" },
    categories: [{ id: "pcat_textiles", is_active: true }],
    images: [{ id: "img_1" }],
    sales_channel_ids: [CHANNEL],
    shipping_profile_id: "sp_default",
    variants: [
      {
        id: "variant_1",
        sku: "KANTHA-SAR-001",
        price_paise: toPaise(3200),
        manage_inventory: true,
        allow_backorder: false,
        weight: 400,
        length: 30,
        height: 5,
        width: 20,
        inventory_items: [{ required_quantity: 1, levels: [level(WAREHOUSE, 3)] }],
      },
    ],
    ...overrides,
  }
}

const context = (warehouse_id: string | null = WAREHOUSE) => ({
  storefront_sales_channel_id: CHANNEL,
  warehouse_id,
})

function input(overrides: Partial<PublishableInput> = {}): PublishableInput {
  return { product: product(), details: details(), context: context(), ...overrides }
}

const codes = (readiness: ReturnType<typeof assertPublishable>) =>
  readiness.blockers.map((blocker) => blocker.code)

describe("assertPublishable on a complete piece", () => {
  it.skip("slice 34: is shown, with the warnings the panel lists and no blocker", () => {
    const readiness = assertPublishable(input())
    expect(readiness.blockers).toEqual([])
    expect(readiness.publishable).toBe(true)
    expect(readiness.verdict).toBe("shown")
    expect(readiness.heading).toBe("Live on the store")
    expect(readiness.warnings.map((warning) => warning.code)).toEqual([
      "no_detail_or_scale_shot",
      "few_images",
      "subtitle_missing",
      "arrival_batch_missing",
    ])
  })

  it("is shown, with the warnings the panel lists and no blocker, before arrival batches", () => {
    const readiness = assertPublishable(input())
    expect(readiness.blockers).toEqual([])
    expect(readiness.publishable).toBe(true)
    expect(readiness.verdict).toBe("shown")
    expect(readiness.heading).toBe("Live on the store")
    expect(readiness.warnings.map((warning) => warning.code)).toEqual([
      "no_detail_or_scale_shot",
      "few_images",
      "subtitle_missing",
    ])
  })

  it("is ready to publish while it is a draft", () => {
    const readiness = assertPublishable(input({ product: product({ status: "draft" }) }))
    expect(readiness.verdict).toBe("ready_to_publish")
    expect(readiness.heading).toBe(READINESS_HEADINGS.ready_to_publish)
  })
})

describe("assertPublishable on the details", () => {
  it("blocks a product with no details row at all, as an imported or scripted product has none", () => {
    const readiness = assertPublishable(input({ details: null }))
    expect(codes(readiness)).toEqual(["details_missing"])
    expect(readiness.verdict).toBe("published_but_hidden")
  })

  it("blocks a saved row the current vocabularies no longer accept, naming the problems", () => {
    const readiness = assertPublishable(
      input({ details: { malformed: true, problems: ["materials.0: Invalid option"] } })
    )
    expect(readiness.blockers).toEqual([
      {
        code: "details_malformed",
        message:
          "The saved listing details no longer match the current vocabularies: materials.0: Invalid option",
      },
    ])
    expect(readiness.verdict).toBe("published_but_hidden")
  })

  it("wants the craft, the item type and an active category", () => {
    expect(codes(assertPublishable(input({ details: details({ craft_key: null }) })))).toEqual([
      "craft_missing",
    ])
    expect(codes(assertPublishable(input({ product: product({ type: null }) })))).toEqual([
      "item_type_missing",
    ])
    expect(
      codes(
        assertPublishable(
          input({ product: product({ categories: [{ id: "pcat_old", is_active: false }] }) })
        )
      )
    ).toEqual(["category_missing"])
  })

  it("counts a category a shopper can't browse, internal or inactive, as none", () => {
    const only = (category: { id: string; is_active: boolean; is_internal: boolean }) =>
      codes(assertPublishable(input({ product: product({ categories: [category] }) })))
    expect(only({ id: "pcat_hidden", is_active: true, is_internal: true })).toEqual([
      "category_missing",
    ])
    expect(only({ id: "pcat_textiles", is_active: true, is_internal: false })).toEqual([])
  })

  it("wants what's included, and the note of an assorted design", () => {
    expect(
      codes(
        assertPublishable(
          input({ details: details({ whats_included: { items: [], excludes: [] } }) })
        )
      )
    ).toEqual(["whats_included_missing"])
    expect(codes(assertPublishable(input({ details: details({ is_assorted: true }) })))).toEqual([
      "assorted_note_missing",
    ])
    expect(
      assertPublishable(
        input({
          details: details({ is_assorted: true, assorted_note: "One fan, design chosen by us" }),
        })
      ).blockers
    ).toEqual([])
  })

  it("wants a stock nature, and dispatch days for a made-to-order piece", () => {
    expect(codes(assertPublishable(input({ details: details({ stock_nature: null }) })))).toEqual([
      "stock_nature_missing",
    ])
    expect(
      codes(
        assertPublishable(
          input({
            details: details({
              stock_nature: "made_to_order",
              dispatch_days_min: null,
              dispatch_days_max: null,
            }),
          })
        )
      )
    ).toEqual(["made_to_order_dispatch_days_missing"])
  })

  it.skip("slice 41: wants the origin's parts, at least one material, a size with a unit and the GST class", () => {
    expect(
      codes(
        assertPublishable(
          input({
            details: details({
              // @ts-expect-error slice 41 brings the place a piece comes from
              state_code: null,
              district: null,
              materials: [],
              specs: [{ key: "saree_length", value: "5.5" }],
              gst_rate_class: null,
            }),
          })
        )
      )
    ).toEqual([
      "state_code_missing",
      "district_missing",
      "materials_missing",
      "size_spec_missing",
      "gst_rate_class_missing",
    ])
  })

  it("wants at least one material and a size with its unit", () => {
    expect(
      codes(
        assertPublishable(
          input({
            details: details({
              materials: [],
              specs: [{ key: "saree_length", value: "5.5" }],
            }),
          })
        )
      )
    ).toEqual(["materials_missing", "size_spec_missing"])
    // A spec that states no size, unit or not, is no size.
    expect(
      codes(
        assertPublishable(
          input({ details: details({ specs: [{ key: "dye", value: "indigo", unit: "dye" }] }) })
        )
      )
    ).toEqual(["size_spec_missing"])
  })

  it("counts a photograph whose note has empty alt text as having none", () => {
    const readiness = assertPublishable(
      input({ details: details({ image_notes: [{ ...details().image_notes[0]!, alt: "" }] }) })
    )
    expect(readiness.publishable).toBe(false)
    expect(readiness.blockers).toEqual([
      { code: "image_alt_missing", message: "A photograph has no alt text", subject: "img_1" },
    ])
  })

  it("wants alt text for every photograph, matched by image id", () => {
    const readiness = assertPublishable(
      input({ product: product({ images: [{ id: "img_1" }, { id: "img_2" }] }) })
    )
    expect(readiness.blockers).toEqual([
      { code: "image_alt_missing", message: "A photograph has no alt text", subject: "img_2" },
    ])
  })

  it("wants a loom for a handwoven piece, and nothing more for another making method", () => {
    expect(
      codes(assertPublishable(input({ details: details({ making_method: "hand_embroidered" }) })))
    ).toEqual([])
    expect(
      codes(assertPublishable(input({ details: details({ making_method: "handwoven" }) })))
    ).toEqual(["loom_type_missing"])
    expect(
      codes(
        assertPublishable(
          input({ details: details({ making_method: "handwoven", loom_type: "pit" }) })
        )
      )
    ).toEqual([])
  })
})

describe("assertPublishable and claims (K.3 blocker 12)", () => {
  it("hides a published piece whose description says handmade without a hand making method, naming the word", () => {
    const readiness = assertPublishable(
      input({ product: product({ description: "Handmade in Birbhum, in running stitch." }) })
    )
    expect(readiness.verdict).toBe("published_but_hidden")
    expect(readiness.blockers).toEqual([
      {
        code: "claim_unsupported",
        message: 'The description says "Handmade", which needs a hand making method',
        subject: "description",
        word: "Handmade",
      },
    ])
  })

  it("shows the same piece once the making method is filled in", () => {
    const readiness = assertPublishable(
      input({
        product: product({ description: "Handmade in Birbhum, in running stitch." }),
        details: details({ making_method: "hand_embroidered" }),
      })
    )
    expect(readiness.blockers).toEqual([])
    expect(readiness.verdict).toBe("shown")
  })

  it("lints the title, the subtitle and the alt text of every photograph of the piece", () => {
    const readiness = assertPublishable(
      input({
        product: product({ title: "Eco-friendly saree", subtitle: "Vintage weave" }),
        details: details({
          image_notes: [
            { ...details().image_notes[0]!, alt: "An antique saree, spread out" },
            // A note for a photograph no longer on the piece renders nowhere.
            { ...details().image_notes[0]!, image_id: "img_gone", alt: "A rare saree" },
          ],
        }),
      })
    )
    expect(readiness.blockers).toEqual([
      {
        code: "claim_unsupported",
        message: 'The title says "Eco-friendly", which is never allowed in product copy',
        subject: "title",
        word: "Eco-friendly",
      },
      {
        code: "claim_unsupported",
        message: 'The subtitle says "Vintage", which is never allowed in product copy',
        subject: "subtitle",
        word: "Vintage",
      },
      {
        code: "claim_unsupported",
        message:
          'The alt text of a photograph says "antique", which is never allowed in product copy',
        subject: "img_1",
        word: "antique",
      },
    ])
  })

  it("names a claim even when the piece has no details to support it", () => {
    expect(
      codes(
        assertPublishable(input({ product: product({ description: "Pure silk." }), details: null }))
      )
    ).toEqual(["details_missing", "claim_unsupported"])
  })
})

describe("assertPublishable on the native record", () => {
  it("wants a photograph, an HSN code, a shipping profile and the storefront sales channel", () => {
    expect(
      codes(
        assertPublishable(
          input({
            product: product({
              images: [],
              hs_code: null,
              shipping_profile_id: null,
              sales_channel_ids: ["sc_other"],
            }),
          })
        )
      )
    ).toEqual([
      "image_missing",
      "hs_code_missing",
      "not_in_storefront_channel",
      "shipping_profile_missing",
    ])
  })

  it("wants at least one variant, so an empty product never reaches a listing", () => {
    expect(codes(assertPublishable(input({ product: product({ variants: [] }) })))).toEqual([
      "variant_missing",
    ])
  })

  it("wants every variant priced in whole rupees with a weight and dimensions", () => {
    const [variant] = product().variants
    const readiness = assertPublishable(
      input({
        product: product({
          variants: [
            { ...variant!, price_paise: toPaise("1499.50") },
            { ...variant!, id: "variant_2", sku: null, price_paise: null, weight: null },
          ],
        }),
      })
    )
    expect(readiness.blockers).toEqual([
      {
        code: "price_not_whole_rupees",
        message: "Variant KANTHA-SAR-001 is not priced in whole rupees",
        subject: "variant_1",
      },
      { code: "sku_missing", message: "Variant variant_2 has no SKU", subject: "variant_2" },
      {
        code: "price_missing",
        message: "Variant variant_2 has no INR price",
        subject: "variant_2",
      },
      {
        code: "parcel_missing",
        message: "Variant variant_2 has no weight or dimensions",
        subject: "variant_2",
      },
    ])
  })

  it("wants every variant's SKU to follow <CRAFT>-<TYPE>-<NNN> with the piece's craft and item type", () => {
    const [variant] = product().variants
    const readiness = assertPublishable(
      input({
        product: product({
          variants: [
            { ...variant!, sku: null },
            { ...variant!, id: "variant_2", sku: "KANTHA-SAR-12" },
            { ...variant!, id: "variant_3", sku: "DOKRA-SAR-001" },
            { ...variant!, id: "variant_4", sku: "KANTHA-SAR-004" },
          ],
        }),
      })
    )
    expect(readiness.blockers).toEqual([
      { code: "sku_missing", message: "Variant variant_1 has no SKU", subject: "variant_1" },
      {
        code: "sku_malformed",
        message: "The SKU KANTHA-SAR-12 does not follow <CRAFT>-<TYPE>-<NNN>, as in KANTHA-SAR-001",
        subject: "variant_2",
      },
      {
        code: "sku_prefix_mismatch",
        message:
          "The SKU DOKRA-SAR-001 does not start with KANTHA-SAR, the piece's craft and item type",
        subject: "variant_3",
      },
    ])
  })

  it("hides a piece whose handle Medusa made from an accented title, naming the handle and the one to retype", () => {
    const accented = product({ handle: "papier-mâché-chhau-mask" })
    const expected = [
      {
        code: "handle_malformed",
        message:
          "The handle papier-mâché-chhau-mask does not follow lower-case a to z, digits and single hyphens; retype it as papier-mache-chhau-mask",
        subject: "handle",
      },
    ]
    const published = assertPublishable(input({ product: accented }))
    expect(published.blockers).toEqual(expected)
    expect(published.verdict).toBe("published_but_hidden")
    const draft = assertPublishable(input({ product: { ...accented, status: "draft" } }))
    expect(draft.verdict).toBe("not_ready")
  })

  it("offers the accent-free handle only when removing the accents alone mends it, never one that drops or changes a letter", () => {
    const blockers = (handle: string) =>
      assertPublishable(input({ product: product({ handle }) })).blockers
    expect(blockers("kāntha-stole")).toEqual([
      {
        code: "handle_malformed",
        message:
          "The handle kāntha-stole does not follow lower-case a to z, digits and single hyphens; retype it as kantha-stole",
        subject: "handle",
      },
    ])
    // A letter with no plain form, a Devanagari word beside Latin ones, a
    // handle written only in Devanagari, and compatibility forms (the ﬁ
    // ligature, a superscript 2, a full-width letter) that a fold could
    // rewrite: each is named alone.
    for (const handle of [
      "straße-tote",
      "kantha-stole-कथ",
      "कांथा-स्टोल",
      "ﬁne-stole",
      "saree²",
      "ｋantha-stole",
    ]) {
      expect(blockers(handle)).toEqual([
        {
          code: "handle_malformed",
          message: `The handle ${handle} does not follow lower-case a to z, digits and single hyphens`,
          subject: "handle",
        },
      ])
    }
  })

  it("says a piece whose handle is empty has none", () => {
    expect(assertPublishable(input({ product: product({ handle: "" }) })).blockers).toEqual([
      { code: "handle_malformed", message: "The piece has no handle", subject: "handle" },
    ])
  })

  it("names an item type whose metadata has no well-formed SKU code", () => {
    const readiness = assertPublishable(
      input({ product: product({ type: { value: "Saree", sku_code: null } }) })
    )
    expect(readiness.blockers).toEqual([
      {
        code: "item_type_sku_code_missing",
        message: "The item type Saree has no three-letter SKU code in its metadata",
      },
    ])
  })

  it("wants a stock level at the warehouse, managed inventory and no backorders", () => {
    const [variant] = product().variants
    expect(
      codes(
        assertPublishable(
          input({
            product: product({
              variants: [
                {
                  ...variant!,
                  manage_inventory: false,
                  allow_backorder: true,
                  inventory_items: [{ required_quantity: 1, levels: [level("sloc_other", 3)] }],
                },
              ],
            }),
          })
        )
      )
    ).toEqual(["inventory_level_missing", "manage_inventory_off", "backorders_on"])
  })

  it("wants every inventory item of a variant stocked at the warehouse, not just one", () => {
    const [variant] = product().variants
    const twoItems = (second: string[]) =>
      input({
        product: product({
          variants: [
            {
              ...variant!,
              inventory_items: [
                { required_quantity: 1, levels: [level(WAREHOUSE, 3)] },
                { required_quantity: 1, levels: second.map((location) => level(location, 3)) },
              ],
            },
          ],
        }),
      })
    expect(codes(assertPublishable(twoItems(["sloc_other"])))).toEqual(["inventory_level_missing"])
    expect(codes(assertPublishable(twoItems([WAREHOUSE, "sloc_other"])))).toEqual([])
    expect(
      codes(
        assertPublishable(
          input({ product: product({ variants: [{ ...variant!, inventory_items: [] }] }) })
        )
      )
    ).toEqual(["inventory_level_missing"])
  })

  it("warns about a third-party photograph without a licence, naming the image, never blocking", () => {
    // K.3's last warning (owner decision 8): provenance is recorded per image,
    // and a third-party photograph the store cannot show a licence for is
    // flagged to the operator; once it names one, the warning goes.
    const thirdParty = (licence: string | null) =>
      assertPublishable(
        input({
          details: details({
            image_notes: [
              {
                image_id: "img_1",
                alt: "Indigo Kantha saree, spread out",
                shot_type: "hero",
                is_actual_piece: false,
                source: "third_party",
                licence,
                credit: "A. Photographer",
                requires_attribution: true,
              },
            ],
          }),
        })
      )
    const unlicensed = thirdParty(null)
    expect(unlicensed.blockers).toEqual([])
    expect(unlicensed.warnings).toContainEqual({
      code: "third_party_image_without_licence",
      message: "A third-party photograph has no licence",
      subject: "img_1",
    })
    expect(thirdParty("CC BY-SA 4.0").warnings.map((warning) => warning.code)).not.toContain(
      "third_party_image_without_licence"
    )
  })

  it("reads the photograph warnings from the notes of the piece's current photographs only", () => {
    // A photograph removed in Media leaves its note behind (#132).
    const warnings = assertPublishable(
      input({
        details: details({
          image_notes: [
            details().image_notes[0]!,
            {
              image_id: "img_gone",
              alt: "The stitches up close",
              shot_type: "detail",
              is_actual_piece: false,
              source: "third_party",
              licence: null,
              credit: "A. Photographer",
              requires_attribution: true,
            },
          ],
        }),
      })
    ).warnings.map((warning) => warning.code)
    expect(warnings).toContain("no_detail_or_scale_shot")
    expect(warnings).not.toContain("third_party_image_without_licence")
  })

  it.skip("slice 34: names a malformed arrival batch apart from a missing one", () => {
    // @ts-expect-error slice 34 brings the arrival batch
    const warningsOf = (collection: PublishableProduct["collection"]) =>
      // @ts-expect-error slice 34 brings the arrival batch
      assertPublishable(input({ product: product({ collection }) })).warnings.map((w) => w.code)
    expect(warningsOf(null)).toContain("arrival_batch_missing")
    expect(warningsOf({ arrived_on: null })).toContain("arrival_batch_malformed")
    const dated = warningsOf({ arrived_on: "2026-09-25" })
    expect(dated).not.toContain("arrival_batch_missing")
    expect(dated).not.toContain("arrival_batch_malformed")
  })

  it("blocks everything while the store has no warehouse, naming the fix", () => {
    const readiness = assertPublishable(input({ context: context(null) }))
    expect(readiness.blockers).toEqual([
      { code: "warehouse_missing", message: "The store has no warehouse: run setup-store" },
    ])
  })

  it("keeps a draft with blockers as not ready", () => {
    const readiness = assertPublishable(
      input({ product: product({ status: "draft", hs_code: null }) })
    )
    expect(readiness.verdict).toBe("not_ready")
    expect(readiness.heading).toBe("Not ready to publish")
  })
})

describe("assertPublishable on a one-of-a-kind piece (K.3 blockers 3, 15, 16 and 17)", () => {
  const [variant] = product().variants
  const oneOfAKind = (overrides: Partial<ProductDetailsInput> = {}) =>
    details({ stock_nature: "one_of_a_kind", ...overrides })
  const stockedAt = (...levels: ReturnType<typeof level>[]) => ({
    ...variant!,
    inventory_items: [{ required_quantity: 1, levels }],
  })
  const piece = (
    variants: PublishableProduct["variants"],
    overrides: Partial<ProductDetailsInput> = {}
  ) => input({ product: product({ variants }), details: oneOfAKind(overrides) })

  it("is shown with its one variant stocked at 1, and still once it has sold", () => {
    expect(assertPublishable(piece([stockedAt(level(WAREHOUSE, 1))])).verdict).toBe("shown")
    expect(assertPublishable(piece([stockedAt(level(WAREHOUSE, 0))])).blockers).toEqual([])
  })

  it("hides the piece at 3 in stock, naming the count", () => {
    const readiness = assertPublishable(piece([stockedAt(level(WAREHOUSE, 3))]))
    expect(readiness.verdict).toBe("published_but_hidden")
    expect(readiness.blockers).toEqual([
      {
        code: "one_of_a_kind_overstocked",
        message: "A one-of-a-kind piece has 3 in stock; it can have at most 1",
      },
    ])
  })

  it("counts the stock at every location, not only the warehouse's", () => {
    expect(
      assertPublishable(piece([stockedAt(level(WAREHOUSE, 1), level("sloc_other", 2))])).blockers
    ).toEqual([
      {
        code: "one_of_a_kind_overstocked",
        message: "A one-of-a-kind piece has 3 in stock; it can have at most 1",
      },
    ])
  })

  it("lets an inventory kit hold exactly one piece's parts, and no more of any part", () => {
    const kit = (first: number, second: number) => ({
      ...variant!,
      inventory_items: [
        { required_quantity: 2, levels: [level(WAREHOUSE, first)] },
        { required_quantity: 1, levels: [level(WAREHOUSE, second)] },
      ],
    })
    expect(assertPublishable(piece([kit(2, 1)])).blockers).toEqual([])
    // Three of a part one piece needs two of: stock for a second piece's part.
    expect(assertPublishable(piece([kit(3, 1)])).blockers).toEqual([
      {
        code: "one_of_a_kind_overstocked",
        message: "A one-of-a-kind piece has 2 in stock; it can have at most 1",
      },
    ])
    // A spare of the other part is as much a second object as a full set.
    expect(assertPublishable(piece([kit(2, 3)])).blockers).toEqual([
      {
        code: "one_of_a_kind_overstocked",
        message: "A one-of-a-kind piece has 3 in stock; it can have at most 1",
      },
    ])
  })

  it("hides the piece once it has a second variant", () => {
    const second = { ...stockedAt(level(WAREHOUSE, 0)), id: "variant_2", sku: "KANTHA-SAR-002" }
    expect(assertPublishable(piece([stockedAt(level(WAREHOUSE, 1)), second])).blockers).toEqual([
      {
        code: "one_of_a_kind_variants",
        message: "A one-of-a-kind piece has 2 variants; it needs exactly one",
      },
    ])
  })

  it("hides the piece when it is marked assorted, even with the assorted note", () => {
    expect(
      assertPublishable(
        piece([stockedAt(level(WAREHOUSE, 1))], {
          is_assorted: true,
          assorted_note: "One fan, design chosen by us",
        })
      ).blockers
    ).toEqual([
      {
        code: "one_of_a_kind_assorted",
        message: "A one-of-a-kind piece cannot be an assorted design",
      },
    ])
  })

  it("hides the piece with backorders on, by the rule every variant already keeps", () => {
    expect(
      codes(
        assertPublishable(piece([{ ...stockedAt(level(WAREHOUSE, 1)), allow_backorder: true }]))
      )
    ).toEqual(["backorders_on"])
  })

  it("leaves a small-batch piece free to hold more, in more than one variant", () => {
    const second = { ...stockedAt(level(WAREHOUSE, 2)), id: "variant_2", sku: "KANTHA-SAR-002" }
    expect(
      assertPublishable(
        input({
          product: product({ variants: [stockedAt(level(WAREHOUSE, 3)), second] }),
          details: details({ is_assorted: true, assorted_note: "One fan, design chosen by us" }),
        })
      ).blockers
    ).toEqual([])
  })
})
