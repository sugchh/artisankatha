import {
  ProductDetailsBody,
  ProductDetailsV1,
  type ProductDetails,
  type ProductDetailsDTO,
} from "@artisankatha/shared"

import { bodyOf, formOf, labelOf, problemsOf, summaryOf } from "../listing-form"

// The old store's test of the facts form's state. A saved fact is the owner's word (ADR 0112), so
// its cases about a fact's source, an owner answer and a reference are deleted, not skipped. The
// other cases are the store's own: text trimmed, a loom for a handwoven piece alone, what the form
// says before a save, and what the widget lists.

const dto = (overrides: Partial<ProductDetailsDTO> = {}): ProductDetailsDTO => ({
  product_id: "prod_fan",
  variants: [],
  images: [],
  details: null,
  readiness: {
    verdict: "not_ready",
    heading: "Not ready to publish",
    publishable: false,
    blockers: [],
    warnings: [],
    sku_suggestions: [],
  },
  ...overrides,
})

describe("the Listing details form", () => {
  it("opens a piece without details on the schema's defaults, each variant with its own SKU", () => {
    const form = formOf(
      dto({
        variants: [
          { id: "variant_a", title: "Assorted", sku: null },
          { id: "variant_b", title: "Large", sku: "PATT-FAN-004" },
        ],
      })
    )

    expect(form.details).toEqual(ProductDetailsV1.parse({}))
    expect(form.skus).toEqual({ variant_a: "", variant_b: "PATT-FAN-004" })
  })

  it("offers the suggested SKU in the field of each variant that needs one", () => {
    const form = formOf(
      dto({
        variants: [{ id: "variant_a", title: "Assorted", sku: "KANTHA-FAN-001" }],
        readiness: {
          ...dto().readiness,
          sku_suggestions: [{ variant_id: "variant_a", sku: "PATT-FAN-008" }],
        },
      })
    )

    expect(form.skus).toEqual({ variant_a: "PATT-FAN-008" })
  })

  it("posts the facts through the shared body schema, with only the SKUs that changed", () => {
    const details = ProductDetailsV1.parse({
      craft_key: "pattachitra",
      materials: ["paint"],
    })
    const variants = [
      { id: "variant_a", sku: null },
      { id: "variant_b", sku: "PATT-FAN-004" },
      { id: "variant_c", sku: null },
    ]

    const body = bodyOf(
      { details, skus: { variant_a: " PATT-FAN-005 ", variant_b: "PATT-FAN-004", variant_c: "" } },
      variants
    )

    expect(ProductDetailsBody.parse(body)).toEqual({
      details,
      variants: [{ id: "variant_a", sku: "PATT-FAN-005" }],
    })
  })

  it("reads a cleared field as not entered and leaves out a row left blank", () => {
    const details = ProductDetailsV1.parse({})
    const form = {
      details: {
        ...details,
        district: " ",
        cluster: "",
        assorted_note: "",
        care_text: "",
        whats_included: {
          items: [
            { quantity: 1, item: "hand fan", note: " " },
            { quantity: 1, item: " " },
          ],
          excludes: ["stand", ""],
        },
        specs: [
          { key: "height" as const, value: "30", unit: " " },
          { key: "width" as const, value: "" },
        ],
        image_notes: [
          {
            image_id: "img_1",
            alt: "",
            shot_type: "hero" as const,
            is_actual_piece: false,
            source: "operator_photo" as const,
            licence: "",
            credit: " ",
            requires_attribution: false,
          },
        ],
      },
      skus: {},
    }

    const body = ProductDetailsBody.parse(bodyOf(form, []))

    expect(body.details).toMatchObject({
      district: null,
      cluster: null,
      assorted_note: null,
      care_text: null,
      whats_included: { items: [{ quantity: 1, item: "hand fan" }], excludes: ["stand"] },
      specs: [{ key: "height", value: "30" }],
      image_notes: [{ image_id: "img_1", alt: "", licence: null, credit: null }],
    })
  })

  it("posts each text field trimmed, with the notes and units that hold words", () => {
    const details = ProductDetailsV1.parse({})
    const form = {
      details: {
        ...details,
        state_code: "in-wb",
        district: " Paschim Medinipur ",
        cluster: " Naya",
        assorted_note: "",
        care_text: " ",
        whats_included: {
          items: [
            { quantity: 1, item: "hand fan", note: " " },
            { quantity: 2, item: " tassel ", note: " silk " },
            { quantity: 1, item: " " },
          ],
          excludes: ["stand", ""],
        },
        specs: [
          { key: "height" as const, value: "30", unit: " " },
          { key: "length" as const, value: " 35 ", unit: " cm " },
          { key: "width" as const, value: "" },
        ],
        image_notes: [
          {
            image_id: "img_1",
            alt: "",
            shot_type: "hero" as const,
            is_actual_piece: false,
            source: "operator_photo" as const,
            licence: "",
            credit: " ",
            requires_attribution: false,
          },
        ],
      },
      skus: {},
    }

    const body = ProductDetailsBody.parse(bodyOf(form, []))

    expect(body.details).toMatchObject({
      state_code: "in-wb",
      district: "Paschim Medinipur",
      cluster: "Naya",
      assorted_note: null,
      care_text: null,
      whats_included: {
        items: [
          { quantity: 1, item: "hand fan" },
          { quantity: 2, item: "tassel", note: "silk" },
        ],
        excludes: ["stand"],
      },
      specs: [
        { key: "height", value: "30" },
        { key: "length", value: "35", unit: "cm" },
      ],
      image_notes: [{ image_id: "img_1", alt: "", licence: null, credit: null }],
    })
  })

  it("posts a loom only for a handwoven piece", () => {
    const facts = (making_method: ProductDetails["making_method"]) =>
      ProductDetailsBody.parse(
        bodyOf(
          {
            details: { ...ProductDetailsV1.parse({}), making_method, loom_type: "pit" },
            skus: {},
          },
          []
        )
      ).details
    expect(facts("handwoven").loom_type).toBe("pit")
    expect(facts("hand_painted").loom_type).toBeNull()
    expect(facts(null).loom_type).toBeNull()
  })

  it("carries a photograph's requires-attribution flag into the save body", () => {
    const details = ProductDetailsV1.parse({})
    const note = {
      image_id: "img_1",
      alt: "A hand fan, photographed by a third party",
      shot_type: "hero" as const,
      is_actual_piece: false,
      source: "third_party" as const,
      licence: "CC BY-SA 4.0",
      credit: "A. Photographer",
      requires_attribution: true,
    }

    const body = ProductDetailsBody.parse(
      bodyOf({ details: { ...details, image_notes: [note] }, skus: {} }, [])
    )

    expect(body.details.image_notes).toEqual([note])
  })

  it("reads a vocabulary key as words", () => {
    expect(labelOf("hand_block_printed")).toBe("Hand block printed")
    expect(labelOf("flat_3")).toBe("Flat 3")
    expect(labelOf("flat_5")).toBe("Flat 5")
  })
})

describe("what the facts form says before a save", () => {
  const facts = (change: Partial<ProductDetails>): ProductDetails => ({
    ...ProductDetailsV1.parse({}),
    ...change,
  })

  it("has nothing to say about facts the schema takes", () => {
    expect(problemsOf(facts({ dispatch_days_min: 1, dispatch_days_max: 3 }))).toEqual({})
  })

  it("asks for fewer days at least than at most, under the days at least", () => {
    expect(problemsOf(facts({ dispatch_days_min: 5, dispatch_days_max: 3 }))).toEqual({
      dispatch_days_min: "This is more than the days at most. Type 3 or fewer.",
    })
  })

  it("names the most days a piece may take, under each field past it", () => {
    expect(problemsOf(facts({ dispatch_days_min: 400, dispatch_days_max: 366 }))).toEqual({
      dispatch_days_min: "Type 365 days or fewer.",
      dispatch_days_max: "Type 365 days or fewer.",
    })
  })
})

describe("what the widget lists", () => {
  const facts = (change: Partial<ProductDetails>): ProductDetails => ({
    ...ProductDetailsV1.parse({}),
    ...change,
  })
  const photos = [
    { id: "img_1", url: "/static/fan-1.webp" },
    { id: "img_2", url: "/static/fan-2.webp" },
  ]
  const note = (image_id: string, alt: string) => ({
    image_id,
    alt,
    shot_type: "hero" as const,
    is_actual_piece: true,
    source: "operator_photo" as const,
    licence: null,
    credit: null,
    requires_attribution: false,
  })
  const valueOf = (details: ProductDetails | null, label: string) =>
    summaryOf(details, photos).find((row) => row.label === label)?.value

  it("lists every fact before the first save, each not saved", () => {
    expect(summaryOf(null, photos)).toEqual([
      { label: "Craft", value: "-" },
      { label: "State", value: "-" },
      { label: "District", value: "-" },
      { label: "Cluster", value: "-" },
      { label: "What's included", value: "-" },
      { label: "Assorted design", value: "-" },
      { label: "Stock nature", value: "-" },
      { label: "Dispatch days", value: "-" },
      { label: "Cash on delivery", value: "-" },
      { label: "Returnable", value: "-" },
      { label: "Making method", value: "-" },
      { label: "Materials", value: "-" },
      { label: "Specs", value: "-" },
      { label: "Care", value: "-" },
      { label: "GST rate class", value: "-" },
      { label: "Photographs with alt text", value: "-" },
    ])
  })

  it("lists the saved facts in the operator's words", () => {
    expect(
      summaryOf(
        facts({
          craft_key: "pattachitra",
          state_code: "in-wb",
          district: "Paschim Medinipur",
          whats_included: {
            items: [
              { quantity: 1, item: "hand fan" },
              { quantity: 2, item: "tassel" },
            ],
            excludes: ["stand"],
          },
          stock_nature: "small_batch",
          dispatch_days_min: 1,
          dispatch_days_max: 3,
          cod_eligible: false,
          making_method: "hand_painted",
          materials: ["plant_fibre", "paint"],
          specs: [
            { key: "length", value: "35", unit: "cm" },
            { key: "finish", value: "matte" },
          ],
          care_text: "Wipe with a dry cloth.",
          gst_rate_class: "flat_5",
          image_notes: [note("img_1", "The painted fan"), note("img_gone", "A removed photograph")],
        }),
        photos
      )
    ).toEqual([
      { label: "Craft", value: "Pattachitra" },
      { label: "State", value: "West Bengal" },
      { label: "District", value: "Paschim Medinipur" },
      { label: "Cluster", value: "-" },
      { label: "What's included", value: "1 hand fan, 2 tassel; not included: stand" },
      { label: "Assorted design", value: "No" },
      { label: "Stock nature", value: "Small batch" },
      { label: "Dispatch days", value: "1 to 3" },
      { label: "Cash on delivery", value: "No" },
      { label: "Returnable", value: "Yes" },
      { label: "Making method", value: "Hand painted" },
      { label: "Materials", value: "Plant fibre, Paint" },
      { label: "Specs", value: "Length 35 cm, Finish matte" },
      { label: "Care", value: "Wipe with a dry cloth." },
      { label: "GST rate class", value: "Flat 5" },
      { label: "Photographs with alt text", value: "1 of 2" },
    ])
  })

  it("reads dispatch days saved as one number, or with one end only", () => {
    const days = (min: number | null, max: number | null) =>
      valueOf(facts({ dispatch_days_min: min, dispatch_days_max: max }), "Dispatch days")
    expect(days(2, 2)).toBe("2")
    expect(days(2, null)).toBe("At least 2")
    expect(days(null, 7)).toBe("Up to 7")
    expect(days(null, null)).toBe("-")
  })

  it("names an assorted design by its note, and lists a loom only for a handwoven piece", () => {
    expect(
      valueOf(
        facts({ is_assorted: true, assorted_note: "One fan, painted at random" }),
        "Assorted design"
      )
    ).toBe("One fan, painted at random")
    expect(valueOf(facts({ is_assorted: true }), "Assorted design")).toBe("Yes, with no note")
    expect(valueOf(facts({ making_method: "handwoven", loom_type: "pit" }), "Loom type")).toBe(
      "Pit"
    )
    expect(valueOf(facts({ making_method: "handwoven" }), "Loom type")).toBe("-")
    expect(valueOf(facts({ making_method: "hand_painted", loom_type: "pit" }), "Loom type")).toBe(
      undefined
    )
  })

  it("says when a piece has no photograph yet", () => {
    expect(
      summaryOf(facts({}), []).find((row) => row.label === "Photographs with alt text")?.value
    ).toBe("No photographs")
  })
})
