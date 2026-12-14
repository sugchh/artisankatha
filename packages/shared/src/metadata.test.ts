import { describe, expect, it } from "vitest"

import { ArrivalBatchV1, TypeMetaV1, readArrivalBatch, readTypeMeta } from "./metadata"

// The old store's metadata.test.ts, its item type and arrival batch parts. The seam is the parser:
// any metadata value in, the typed value or nothing out, never a throw. The file's other parts come
// with their slices: the store's switches with the pause (slice 47), and the cart's and the
// order's with the payment attempt (slice 58).

describe("TypeMetaV1 and readTypeMeta", () => {
  it("keeps the item type's three-letter SKU code and treats anything else as absent", () => {
    expect(readTypeMeta({ v: 1, sku_code: "SAR" })).toEqual({ v: 1, sku_code: "SAR" })
    expect(TypeMetaV1.safeParse({ v: 1, sku_code: "sar" }).success).toBe(false)
    expect(TypeMetaV1.safeParse({ v: 1, sku_code: "SARE" }).success).toBe(false)
    expect(readTypeMeta(null)).toBeUndefined()
    expect(readTypeMeta({ sku_code: "SAR" })).toBeUndefined()
  })

  it.skip("slice 42: keeps the item type's plural in lower case, and reads a blank or odd one as none without losing the code", () => {
    expect(readTypeMeta({ v: 1, sku_code: "DIA", plural: "diaries" })).toEqual({
      v: 1,
      sku_code: "DIA",
      plural: "diaries",
    })
    // @ts-expect-error slice 42 brings an item type's plural
    expect(readTypeMeta({ v: 1, sku_code: "SPC", plural: " Spectacle Cases " })?.plural).toBe(
      "spectacle cases"
    )
    expect(readTypeMeta({ v: 1, sku_code: "DIA", plural: "  " })).toEqual({ v: 1, sku_code: "DIA" })
    expect(readTypeMeta({ v: 1, sku_code: "DIA", plural: 2 })).toEqual({ v: 1, sku_code: "DIA" })
  })
})

describe("ArrivalBatchV1 and readArrivalBatch", () => {
  it("keeps the arrival date and a note of at most 120 characters", () => {
    expect(readArrivalBatch({ v: 1, arrived_on: "2026-09-25" })).toEqual({
      v: 1,
      arrived_on: "2026-09-25",
    })
    expect(
      readArrivalBatch({ v: 1, arrived_on: "2026-09-25", note: "From Nanoor and Bolpur." })
    ).toEqual({ v: 1, arrived_on: "2026-09-25", note: "From Nanoor and Bolpur." })
    expect(ArrivalBatchV1.safeParse({ v: 1, arrived_on: "25 September" }).success).toBe(false)
    expect(
      ArrivalBatchV1.safeParse({ v: 1, arrived_on: "2026-09-25", note: "x".repeat(121) }).success
    ).toBe(false)
    expect(readArrivalBatch({ arrived_on: "2026-09-25" })).toBeUndefined()
    expect(readArrivalBatch(undefined)).toBeUndefined()
  })
})
