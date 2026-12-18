import { describe, expect, it } from "vitest"

import { describeWhatsIncluded, includedSentences } from "./whats-included"

// The one describer of what a buyer receives (04 E.4.4 row 7; 03 §2.4.1):
// the product page, the bag, the emails and the invoice all read this
// sentence, so the words live once.

describe("describeWhatsIncluded", () => {
  it("writes one item as a sentence", () => {
    expect(describeWhatsIncluded({ items: [{ quantity: 1, item: "saree" }], excludes: [] })).toBe(
      "One saree."
    )
  })

  it("joins the items with commas and 'and', counts in words up to ten and in figures past it", () => {
    expect(
      describeWhatsIncluded({
        items: [
          { quantity: 1, item: "necklace" },
          { quantity: 2, item: "earrings" },
        ],
        excludes: [],
      })
    ).toBe("One necklace and two earrings.")
    expect(
      describeWhatsIncluded({
        items: [
          { quantity: 4, item: "baskets" },
          { quantity: 1, item: "lid" },
          { quantity: 12, item: "napkins" },
        ],
        excludes: [],
      })
    ).toBe("Four baskets, one lid and 12 napkins.")
  })

  it("adds an item's note in brackets", () => {
    expect(
      describeWhatsIncluded({
        items: [{ quantity: 1, item: "basket with lid", note: "the lid lifts off" }],
        excludes: [],
      })
    ).toBe("One basket with lid (the lid lifts off).")
  })

  it("names what is not included as a second sentence", () => {
    expect(
      describeWhatsIncluded({
        items: [{ quantity: 1, item: "saree" }],
        excludes: ["blouse piece"],
      })
    ).toBe("One saree. Blouse piece not included.")
    expect(
      describeWhatsIncluded({
        items: [{ quantity: 1, item: "tray" }],
        excludes: ["cloth", "stones"],
      })
    ).toBe("One tray. Cloth and stones not included.")
  })

  it("says nothing for an empty list, which the gate never lets through", () => {
    expect(describeWhatsIncluded({ items: [], excludes: [] })).toBe("")
  })
})

describe("includedSentences", () => {
  const included = { items: [{ quantity: 1, item: "saree" }], excludes: ["blouse piece"] }

  it("writes what is included, then an assorted design's disclosure with its full stop", () => {
    expect(
      includedSentences({ whats_included: included, is_assorted: false, assorted_note: null })
    ).toEqual(["One saree. Blouse piece not included."])
    expect(
      includedSentences({
        whats_included: included,
        is_assorted: true,
        assorted_note: "You receive one of the designs shown",
      })
    ).toEqual(["One saree. Blouse piece not included.", "You receive one of the designs shown."])
  })

  it("writes nothing for a piece with no items recorded and no disclosure", () => {
    expect(
      includedSentences({
        whats_included: { items: [], excludes: [] },
        is_assorted: false,
        assorted_note: null,
      })
    ).toEqual([])
  })
})
