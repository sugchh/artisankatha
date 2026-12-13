import { describe, expect, it } from "vitest"

import { ProductDetailsBody } from "./product-details"

// The old store's contracts/product-details.test.ts, with two cases of the store's own. Two old
// cases read the craft, which comes with slice 41, so they wait. Their lines that read a source or
// the "unconfirmed" making method are gone, since a saved fact is the owner's word (ADR 0112).

describe("ProductDetailsBody", () => {
  it.skip("slice 41: fills the facts' defaults and leaves every SKU alone when no variant is named", () => {
    const body = ProductDetailsBody.parse({ details: { craft_key: "pattachitra" } })

    expect(body.variants).toEqual([])
    expect(body.details).toMatchObject({
      craft_key: "pattachitra",
      whats_included: { items: [], excludes: [] },
    })
  })

  it("reads the facts through the one schema, so made to order is never COD or returnable", () => {
    const body = ProductDetailsBody.parse({
      details: { stock_nature: "made_to_order", cod_eligible: true, returnable: true },
    })

    expect(body.details).toMatchObject({ cod_eligible: false, returnable: false })
  })

  it("takes a confirmed SKU as typed, trimmed, and refuses a blank one", () => {
    expect(
      ProductDetailsBody.parse({
        details: {},
        variants: [{ id: "variant_1", sku: " KANTHA-fan-1 " }],
      }).variants
    ).toEqual([{ id: "variant_1", sku: "KANTHA-fan-1" }])
    expect(
      ProductDetailsBody.safeParse({ details: {}, variants: [{ id: "variant_1", sku: " " }] })
        .success
    ).toBe(false)
  })

  it.skip("slice 41: refuses facts outside the vocabularies and a body without facts", () => {
    expect(ProductDetailsBody.safeParse({ details: { craft_key: "not-a-craft" } }).success).toBe(
      false
    )
    expect(ProductDetailsBody.safeParse({ variants: [] }).success).toBe(false)
  })

  // The store's own cases, for the five facts the schema has so far (ADR 0109).
  it("fills the defaults of the facts there are, and leaves every SKU alone when no variant is named", () => {
    const body = ProductDetailsBody.parse({ details: {} })

    expect(body.variants).toEqual([])
    expect(body.details).toMatchObject({
      stock_nature: null,
      dispatch_days_min: null,
      dispatch_days_max: null,
      cod_eligible: true,
      returnable: true,
    })
  })

  it("refuses a stock nature outside the list, and a body without facts", () => {
    expect(ProductDetailsBody.safeParse({ details: { stock_nature: "rented" } }).success).toBe(
      false
    )
    expect(ProductDetailsBody.safeParse({ variants: [] }).success).toBe(false)
  })
})
