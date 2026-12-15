import { describe, expect, it } from "vitest"

import { PincodeQuery, PincodeResponse } from "./pincodes"

describe("PincodeQuery", () => {
  it("takes the payment mode, with no variant asked about and no bag by default", () => {
    expect(PincodeQuery.parse({ mode: "prepaid" })).toEqual({ mode: "prepaid", variant_id: [] })
    expect(PincodeQuery.parse({ mode: "cod" })).toEqual({ mode: "cod", variant_id: [] })
    expect(PincodeQuery.safeParse({}).success).toBe(false)
    expect(PincodeQuery.safeParse({ mode: "upi" }).success).toBe(false)
  })

  it("takes the variants asked about, one or many, as the parser hands them over", () => {
    expect(PincodeQuery.parse({ mode: "prepaid", variant_id: "variant_1" })).toEqual({
      mode: "prepaid",
      variant_id: ["variant_1"],
    })
    expect(PincodeQuery.parse({ mode: "prepaid", variant_id: ["variant_1", "variant_2"] })).toEqual(
      { mode: "prepaid", variant_id: ["variant_1", "variant_2"] }
    )
    expect(PincodeQuery.safeParse({ mode: "prepaid", variant_id: [""] }).success).toBe(false)
  })

  it("takes the checkout's bag, and refuses a blank one", () => {
    expect(PincodeQuery.parse({ mode: "cod", cart_id: " cart_1 " })).toEqual({
      mode: "cod",
      variant_id: [],
      cart_id: "cart_1",
    })
    expect(PincodeQuery.safeParse({ mode: "cod", cart_id: "" }).success).toBe(false)
  })
})

describe("PincodeResponse", () => {
  it("accepts a served PIN with its promise and cash on delivery", () => {
    const body = {
      state_code: "in-wb",
      state_name: "West Bengal",
      district_suggestion: "Kolkata",
      serviceable: true,
      cod_available: true,
      cod_reason: null,
      promise: { dispatch_by: "2026-10-03", window_start: "2026-10-06", window_end: "2026-10-10" },
    }
    expect(PincodeResponse.parse(body)).toEqual(body)
  })

  it("accepts a served PIN whose bag cannot be paid for on delivery, with the rule that failed", () => {
    const body = {
      state_code: "in-wb",
      state_name: "West Bengal",
      district_suggestion: "Kolkata",
      serviceable: true,
      cod_available: false,
      cod_reason: "order_over_limit",
      promise: null,
    }
    expect(PincodeResponse.parse(body)).toEqual(body)
    expect(PincodeResponse.safeParse({ ...body, cod_reason: "bad_luck" }).success).toBe(false)
  })

  it("accepts the answer given while the courier cannot be reached: nothing known, prepaid open", () => {
    const body = {
      state_code: null,
      state_name: null,
      district_suggestion: null,
      serviceable: true,
      cod_available: false,
      cod_reason: "serviceability_unavailable",
      promise: null,
    }
    expect(PincodeResponse.parse(body)).toEqual(body)
  })

  it("refuses a promise whose dates are not ISO calendar dates", () => {
    expect(
      PincodeResponse.safeParse({
        state_code: null,
        state_name: null,
        district_suggestion: null,
        serviceable: true,
        cod_available: false,
        cod_reason: null,
        promise: { dispatch_by: "3 October", window_start: "2026-10-06", window_end: "2026-10-10" },
      }).success
    ).toBe(false)
  })
})
