import { describe, expect, it } from "vitest"

import { toPaise } from "../money"
import { PRICE_BANDS, priceBandOf } from "./index"

// The old store's vocab/index.test.ts, its price bands' part. Its other cases test lists that come
// with a piece's facts in round 3, and come in with them.

describe("PRICE_BANDS and priceBandOf", () => {
  it("are the four bands of 05 §7.26 with URL keys, in price order", () => {
    expect(PRICE_BANDS.map((band) => [band.key, band.label])).toEqual([
      ["under-1000", "Under ₹1,000"],
      ["1000-2999", "₹1,000 to ₹2,999"],
      ["3000-9999", "₹3,000 to ₹9,999"],
      ["10000-and-over", "₹10,000 and over"],
    ])
  })

  it("places a price in exactly one band at every edge", () => {
    expect(priceBandOf(toPaise(999)).key).toBe("under-1000")
    expect(priceBandOf(toPaise("999.99")).key).toBe("under-1000")
    expect(priceBandOf(toPaise(1000)).key).toBe("1000-2999")
    expect(priceBandOf(toPaise(2999)).key).toBe("1000-2999")
    expect(priceBandOf(toPaise(3000)).key).toBe("3000-9999")
    expect(priceBandOf(toPaise(9999)).key).toBe("3000-9999")
    expect(priceBandOf(toPaise(10000)).key).toBe("10000-and-over")
    expect(priceBandOf(toPaise(250000)).key).toBe("10000-and-over")
  })
})
