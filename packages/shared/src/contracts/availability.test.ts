import { describe, expect, it } from "vitest"

import { AVAILABILITY_MAX_VARIANTS, AvailabilityQuery, AvailabilityResponse } from "./availability"

describe("AvailabilityQuery", () => {
  it("takes one variant id or many, up to 48, and the viewer's cart when they have one", () => {
    expect(AvailabilityQuery.parse({ variant_id: "variant_1" })).toEqual({
      variant_id: ["variant_1"],
    })
    expect(
      AvailabilityQuery.parse({ variant_id: ["variant_1", "variant_2"], cart_id: "cart_1" })
    ).toEqual({ variant_id: ["variant_1", "variant_2"], cart_id: "cart_1" })
    expect(AvailabilityQuery.safeParse({ variant_id: "variant_1", cart_id: "" }).success).toBe(
      false
    )
    expect(AvailabilityQuery.safeParse({}).success).toBe(false)
    expect(AvailabilityQuery.safeParse({ variant_id: [] }).success).toBe(false)
    expect(
      AvailabilityQuery.safeParse({
        variant_id: Array.from({ length: AVAILABILITY_MAX_VARIANTS + 1 }, (_, i) => `v${i}`),
      }).success
    ).toBe(false)
  })
})

describe("AvailabilityResponse", () => {
  it("accepts a state per variant", () => {
    const body = {
      variants: [
        { variant_id: "variant_1", state: "in_stock", available_quantity: 3 },
        { variant_id: "variant_2", state: "sold_out", available_quantity: 0 },
      ],
    }
    expect(AvailabilityResponse.parse(body)).toEqual(body)
    expect(
      AvailabilityResponse.safeParse({
        variants: [{ variant_id: "v", state: "in_stock", available_quantity: -1 }],
      }).success
    ).toBe(false)
  })
})
