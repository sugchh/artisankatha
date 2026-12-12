import { describe, expect, it } from "vitest"

import { ProductDetailsV1 } from "./details"

// The old store's catalogue/details.test.ts. The seam is the schema a save checks a piece's facts
// against. The schema has five of the old store's 22 facts so far (ADR 0109). The cases that read
// the others wait for slice 32, whose publish gate reads every fact.

describe("ProductDetailsV1", () => {
  it.skip("slice 32: fills every default, so a first partial save from the widget is a valid row", () => {
    expect(ProductDetailsV1.parse({})).toEqual({
      craft_key: null,
      state_code: null,
      district: null,
      cluster: null,
      origin_confidence: null,
      whats_included: { items: [], excludes: [] },
      is_assorted: false,
      assorted_note: null,
      stock_nature: null,
      dispatch_days_min: null,
      dispatch_days_max: null,
      cod_eligible: true,
      returnable: true,
      making_method: "unconfirmed",
      loom_type: null,
      materials: [],
      specs: [],
      care_text: null,
      care_confirmed: false,
      gst_rate_class: null,
      image_notes: [],
      sources: {},
    })
  })

  it.skip("slice 32: accepts only registry crafts, table states and vocabulary keys", () => {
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

  it.skip("slice 32: accepts a source only for a fact that exists", () => {
    const source = {
      kind: "user",
      ref: "Owner answer, 2026-09-27",
      confirmed_at: "2026-09-27T10:00:00Z",
    }
    expect(
      ProductDetailsV1.safeParse({
        sources: { district: source, "materials.cotton": source, "specs.length": source },
      }).success
    ).toBe(true)
    expect(ProductDetailsV1.safeParse({ sources: { title: source } }).success).toBe(false)
    expect(ProductDetailsV1.safeParse({ sources: { "materials.velvet": source } }).success).toBe(
      false
    )
    expect(
      ProductDetailsV1.safeParse({ sources: { district: { ...source, kind: "guess" } } }).success
    ).toBe(false)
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

  it("keeps the dispatch days in order", () => {
    expect(ProductDetailsV1.safeParse({ dispatch_days_min: 5, dispatch_days_max: 2 }).success).toBe(
      false
    )
    expect(ProductDetailsV1.safeParse({ dispatch_days_min: 1, dispatch_days_max: 2 }).success).toBe(
      true
    )
  })

  it.skip("slice 32: keeps an image note's alt text as it is, empty included, for the gate to judge", () => {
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
    // @ts-expect-error slice 32: the schema has no photograph notes yet
    expect(row.image_notes[0]?.alt).toBe("")
  })

  it.skip("slice 32: records whether a photograph's licence requires attribution, and assumes it does not", () => {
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
    // @ts-expect-error slice 32: the schema has no photograph notes yet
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
    // @ts-expect-error slice 32: the schema has no photograph notes yet
    expect(credited.image_notes[0]?.requires_attribution).toBe(true)
    expect(
      ProductDetailsV1.safeParse({ image_notes: [{ ...note, requires_attribution: "yes" }] })
        .success
    ).toBe(false)
  })
})
