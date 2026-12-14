import { describe, expect, it } from "vitest"

import { toPaise } from "../money"
import {
  IMAGE_SOURCES,
  LOOM_TYPES,
  MAKING_METHODS,
  MATERIAL_KEYS,
  PRICE_BANDS,
  SHOT_TYPES,
  SIZE_SPEC_KEYS,
  SPEC_KEYS,
  STOCK_NATURES,
  priceBandOf,
} from "./index"

// The old store's vocab/index.test.ts. A saved fact is the owner's word (ADR 0112), so the old
// cases of where a fact came from are gone: a material's need for a source other than a
// photograph, the specs a photograph may stand behind, the kinds of source and the fact keys a
// source is kept under, and the "unconfirmed" making method and the origin's confidence with them.
// The GST rate classes live with the GST rules (../gst).

describe("MATERIAL_KEYS", () => {
  it("has no terracotta, which the old store's words use as a colour", () => {
    expect(MATERIAL_KEYS).toContain("sabai_grass")
    expect(MATERIAL_KEYS).not.toContain("terracotta")
  })
})

describe("the small vocabularies", () => {
  it("hold the old store's values", () => {
    expect([...SPEC_KEYS]).toEqual([
      "length",
      "width",
      "height",
      "diameter",
      "weight",
      "saree_length",
      "blouse_piece",
      "closure",
      "finish",
      "pattern",
      "fibre_count",
      "dye",
    ])
    expect([...SIZE_SPEC_KEYS]).toEqual(["length", "width", "height", "diameter", "saree_length"])
    expect([...MAKING_METHODS]).toEqual([
      "hand_block_printed",
      "handwoven",
      "hand_embroidered",
      "hand_painted",
      "lost_wax_cast",
      "hand_plaited",
      "hand_carved",
      "wheel_thrown",
      "other",
    ])
    expect([...LOOM_TYPES]).toEqual(["pit", "frame", "jacquard_handloom", "unknown"])
    expect([...STOCK_NATURES]).toEqual(["one_of_a_kind", "small_batch", "made_to_order"])
    expect([...SHOT_TYPES]).toEqual([
      "hero",
      "full",
      "detail",
      "scale",
      "reverse",
      "label",
      "context",
    ])
    expect([...IMAGE_SOURCES]).toEqual(["operator_photo", "supplier_photo", "third_party"])
  })
})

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
