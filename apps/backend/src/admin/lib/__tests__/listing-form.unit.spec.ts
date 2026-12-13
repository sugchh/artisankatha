import {
  ProductDetailsBody,
  ProductDetailsV1,
  type ProductDetails,
  type ProductDetailsDTO,
} from "@artisankatha/shared"

import { bodyOf, formOf, labelOf, problemsOf, summaryOf } from "../listing-form"

// The old store's test of the facts form's state. A saved fact is the owner's word (ADR 0112), so
// its cases about a fact's source, an owner answer and a reference are deleted, not skipped. A case
// about facts the table doesn't hold yet waits for the slice that adds them. The last cases are the
// store's own: what the form says before a save, and what the widget lists.

const dto = (overrides: Partial<ProductDetailsDTO> = {}): ProductDetailsDTO => ({
  product_id: "prod_fan",
  variants: [],
  // @ts-expect-error slice 32: the answer carries the piece's photographs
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

  it.skip("slice 32: offers the suggested SKU in the field of each variant that needs one", () => {
    const form = formOf(
      dto({
        variants: [{ id: "variant_a", title: "Assorted", sku: "KANTHA-FAN-001" }],
        // @ts-expect-error slice 32: the answer carries the readiness and its SKU suggestions
        readiness: {
          // @ts-expect-error slice 32: the answer carries the readiness and its SKU suggestions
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

  it.skip("slice 41: reads a cleared field as not entered and leaves out a row left blank", () => {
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

  it.skip("slice 32: carries a photograph's requires-attribution flag into the save body", () => {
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
      // @ts-expect-error slice 32: the facts hold a note for each photograph
      bodyOf({ details: { ...details, image_notes: [note] }, skus: {} }, [])
    )

    // @ts-expect-error slice 32: the facts hold a note for each photograph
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
  const valueOf = (details: ProductDetails | null, label: string) =>
    summaryOf(details).find((row) => row.label === label)?.value

  it("lists every fact before the first save, each not saved", () => {
    expect(summaryOf(null)).toEqual([
      { label: "Stock nature", value: "-" },
      { label: "Dispatch days", value: "-" },
      { label: "Cash on delivery", value: "-" },
      { label: "Returnable", value: "-" },
    ])
  })

  it("lists the saved facts in the operator's words", () => {
    expect(
      summaryOf(
        facts({
          stock_nature: "small_batch",
          dispatch_days_min: 1,
          dispatch_days_max: 3,
          cod_eligible: false,
        })
      )
    ).toEqual([
      { label: "Stock nature", value: "Small batch" },
      { label: "Dispatch days", value: "1 to 3" },
      { label: "Cash on delivery", value: "No" },
      { label: "Returnable", value: "Yes" },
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
})
