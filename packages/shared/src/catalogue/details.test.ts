import { describe, expect, it } from "vitest"

import { ProductDetailsV1 } from "./details"

// The old store's catalogue/details.test.ts. The seam is the schema a save checks a piece's facts
// against. The schema has every old fact but the place a piece comes from (slice 41), so the two
// old cases that read it wait, and the store's own cases stand in. A saved fact is the owner's word (ADR 0112), so the old case of a fact's source is
// gone, and so are the lines of a confirmation, a confidence and the "unconfirmed" making method.

describe("ProductDetailsV1", () => {
  it.skip("slice 41: fills every default, so a first partial save from the widget is a valid row", () => {
    expect(ProductDetailsV1.parse({})).toEqual({
      craft_key: null,
      state_code: null,
      district: null,
      cluster: null,
      whats_included: { items: [], excludes: [] },
      is_assorted: false,
      assorted_note: null,
      stock_nature: null,
      dispatch_days_min: null,
      dispatch_days_max: null,
      cod_eligible: true,
      returnable: true,
      making_method: null,
      loom_type: null,
      materials: [],
      specs: [],
      care_text: null,
      gst_rate_class: null,
      image_notes: [],
    })
  })

  it("fills every default but the place's, which comes with slice 41", () => {
    expect(ProductDetailsV1.parse({})).toEqual({
      craft_key: null,
      whats_included: { items: [], excludes: [] },
      is_assorted: false,
      assorted_note: null,
      stock_nature: null,
      dispatch_days_min: null,
      dispatch_days_max: null,
      cod_eligible: true,
      returnable: true,
      making_method: null,
      loom_type: null,
      materials: [],
      specs: [],
      care_text: null,
      gst_rate_class: null,
      image_notes: [],
    })
  })

  it("accepts only the store's crafts and its lists' keys", () => {
    expect(ProductDetailsV1.safeParse({ craft_key: "kantha" }).success).toBe(true)
    expect(ProductDetailsV1.safeParse({ craft_key: "Kantha" }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ craft_key: "ajrakh" }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ materials: ["cotton", "textile"] }).success).toBe(true)
    expect(ProductDetailsV1.safeParse({ materials: ["brass alloy"] }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ specs: [{ key: "colour", value: "red" }] }).success).toBe(
      false
    )
    expect(ProductDetailsV1.safeParse({ gst_rate_class: "flat_3" }).success).toBe(true)
    expect(ProductDetailsV1.safeParse({ gst_rate_class: "flat_12" }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ making_method: "machine_made" }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ making_method: "unconfirmed" }).success).toBe(false)
  })

  it("caps what the operator types, since the facts route takes it from Admin", () => {
    const item = { quantity: 1, item: "saree" }
    expect(
      ProductDetailsV1.safeParse({ whats_included: { items: [item], excludes: [] } }).success
    ).toBe(true)
    expect(
      ProductDetailsV1.safeParse({
        whats_included: { items: Array.from({ length: 21 }, () => item), excludes: [] },
      }).success
    ).toBe(false)
    expect(ProductDetailsV1.safeParse({ care_text: "x".repeat(1000) }).success).toBe(true)
    expect(ProductDetailsV1.safeParse({ care_text: "x".repeat(1001) }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ assorted_note: "  " }).success).toBe(false)
  })

  it.skip("slice 41: accepts only registry crafts, table states and vocabulary keys", () => {
    expect(ProductDetailsV1.safeParse({ craft_key: "kantha" }).success).toBe(true)
    expect(ProductDetailsV1.safeParse({ craft_key: "Kantha" }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ craft_key: "ajrakh" }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ state_code: "in-wb" }).success).toBe(true)
    expect(ProductDetailsV1.safeParse({ state_code: "WB" }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ materials: ["cotton", "textile"] }).success).toBe(true)
    expect(ProductDetailsV1.safeParse({ materials: ["brass alloy"] }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ specs: [{ key: "colour", value: "red" }] }).success).toBe(
      false
    )
    expect(ProductDetailsV1.safeParse({ gst_rate_class: "flat_3" }).success).toBe(true)
    expect(ProductDetailsV1.safeParse({ gst_rate_class: "flat_12" }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ making_method: "machine_made" }).success).toBe(false)
  })

  it("forces cash on delivery and returns off for a made-to-order piece", () => {
    const row = ProductDetailsV1.parse({
      stock_nature: "made_to_order",
      cod_eligible: true,
      returnable: true,
      dispatch_days_min: 10,
      dispatch_days_max: 15,
    })
    expect(row.cod_eligible).toBe(false)
    expect(row.returnable).toBe(false)
    expect(ProductDetailsV1.parse({ stock_nature: "small_batch" }).cod_eligible).toBe(true)
  })

  it("keeps a loom only for a handwoven piece", () => {
    expect(ProductDetailsV1.parse({ making_method: "handwoven", loom_type: "pit" }).loom_type).toBe(
      "pit"
    )
    expect(
      ProductDetailsV1.parse({ making_method: "hand_embroidered", loom_type: "pit" }).loom_type
    ).toBeNull()
  })

  it("keeps the dispatch days in order", () => {
    expect(ProductDetailsV1.safeParse({ dispatch_days_min: 5, dispatch_days_max: 2 }).success).toBe(
      false
    )
    expect(ProductDetailsV1.safeParse({ dispatch_days_min: 1, dispatch_days_max: 2 }).success).toBe(
      true
    )
  })

  it("keeps an image note's alt text as it is, empty included, for the gate to judge", () => {
    const row = ProductDetailsV1.parse({
      image_notes: [
        {
          image_id: "img_1",
          alt: "  ",
          shot_type: "hero",
          is_actual_piece: true,
          source: "operator_photo",
          licence: "Owner's own photograph",
          credit: null,
        },
      ],
    })
    expect(row.image_notes[0]?.alt).toBe("")
  })

  it("records whether a photograph's licence requires attribution, and assumes it does not", () => {
    // The caption rule (K.6, owner decision 8): a credit renders on the image
    // only when the licence requires attribution, so the note says whether it
    // does. The owner's own photograph never does; a CC BY-SA photograph does.
    const note = {
      image_id: "img_1",
      alt: "The saree spread out",
      shot_type: "hero",
      is_actual_piece: true,
      source: "operator_photo",
      licence: "Owner's own photograph",
      credit: null,
    }
    expect(ProductDetailsV1.parse({ image_notes: [note] }).image_notes[0]).toMatchObject({
      requires_attribution: false,
    })
    const credited = ProductDetailsV1.parse({
      image_notes: [
        {
          ...note,
          source: "third_party",
          licence: "CC BY-SA 4.0",
          credit: "A. Photographer",
          requires_attribution: true,
        },
      ],
    })
    expect(credited.image_notes[0]?.requires_attribution).toBe(true)
    expect(
      ProductDetailsV1.safeParse({ image_notes: [{ ...note, requires_attribution: "yes" }] })
        .success
    ).toBe(false)
  })
})
