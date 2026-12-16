import { describe, expect, it } from "vitest"

import type { WhatsIncluded } from "@artisankatha/shared"

import { COUNTRY_OF_ORIGIN, SELLER_DETAIL_TERMS, TAX_NOTE, netQuantity } from "./declaration"

// The old store's declaration.test.ts. The catalogue's answer names a spec by its words (ADR 0122).

type Spec = Readonly<{ term: string; value: string; unit?: string }>

const ONE_SAREE: WhatsIncluded = { items: [{ quantity: 1, item: "saree" }], excludes: [] }

const facts = (overrides: { specs?: Spec[]; whats_included?: WhatsIncluded } = {}) => ({
  specs: [],
  whats_included: ONE_SAREE,
  ...overrides,
})

describe("netQuantity", () => {
  it("is the saree's length with its unit, else the pieces what's included counts", () => {
    expect(netQuantity(facts({ specs: [{ term: "Saree length", value: "5.5", unit: "m" }] }))).toBe(
      "5.5 m"
    )
    expect(netQuantity(facts())).toBe("1 piece")
    expect(
      netQuantity(
        facts({
          whats_included: {
            items: [
              { quantity: 1, item: "necklace" },
              { quantity: 2, item: "earrings" },
            ],
            excludes: [],
          },
        })
      )
    ).toBe("3 pieces")
  })

  it("declares a saree length recorded in centimetres in metres", () => {
    expect(
      netQuantity(facts({ specs: [{ term: "Saree length", value: "550", unit: "cm" }] }))
    ).toBe("5.5 m")
    expect(
      netQuantity(facts({ specs: [{ term: "Saree length", value: "600", unit: "cm" }] }))
    ).toBe("6 m")
  })
})

describe("the declaration's words", () => {
  it("names each fact a piece's seller details state", () => {
    expect(SELLER_DETAIL_TERMS).toEqual({
      generic_name: "Generic name",
      net_quantity: "Net quantity",
      mrp: "MRP",
      country_of_origin: "Country of origin",
      consumer_care: "Consumer care",
      grievance_officer: "Grievance officer",
      sku: "Piece code",
    })
    expect(COUNTRY_OF_ORIGIN).toBe("India")
    expect(TAX_NOTE).toBe("inclusive of taxes")
  })
})
