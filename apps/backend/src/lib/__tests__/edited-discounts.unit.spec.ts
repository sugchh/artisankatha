import { discountsOfPieces, type BoughtLine } from "../edited-discounts"

// The store's own (ADR 0194): what is left of a line's discount once an edit changes its number of
// pieces. Medusa keeps the rupees of all the pieces on the ones that stay, so the shopper would get
// the full price back for a piece that they paid less for.

const off = (amount: number, over = {}) => ({
  ...{ code: "MONSOON", promotion_id: "promo_1", is_tax_inclusive: true, amount },
  ...over,
})
/** Three pieces with this taken off them together. */
const line = (...adjustments: ReturnType<typeof off>[]): BoughtLine => ({
  quantity: 3,
  adjustments,
})
const PERCENT = [{ code: "MONSOON", application_method: { type: "percentage" } }]
const FIXED = [{ code: "MONSOON", application_method: { type: "fixed" } }]

const amounts = (...args: Parameters<typeof discountsOfPieces>) =>
  discountsOfPieces(...args).map(({ amount }) => amount)

describe("the discount of the pieces that an edit leaves", () => {
  it("is their own part of it, whatever kind it was", () => {
    // 12.5% off three pieces of ₹999 is ₹374.625.
    expect(discountsOfPieces(line(off(374.625)), 1, PERCENT)).toEqual([off(124.875)])
    // ₹100 off the order came to ₹33.33 a piece, and that is what the shopper paid less for each.
    expect(amounts(line(off(100)), 2, FIXED)).toEqual([expect.closeTo(66.6667, 4)])
    expect(amounts(line(off(300), off(90, { code: "SECOND" })), 1, PERCENT)).toEqual([100, 30])
  })

  it("grows with a piece that is added when it is a percentage, and an amount stays what it was", () => {
    expect(amounts(line(off(374.625)), 4, PERCENT)).toEqual([499.5])
    expect(amounts(line(off(100)), 4, FIXED)).toEqual([100])
  })

  it("grows no further than the promotion goes", () => {
    const upTo = (max_quantity: number, over = {}) => [
      {
        ...{ code: "MONSOON", type: "standard" },
        application_method: { type: "percentage", allocation: "each", max_quantity },
        ...over,
      },
    ]
    // Off two of the three pieces, off all three with one more to go, and off as many as there are.
    expect(amounts(line(off(300)), 5, upTo(2))).toEqual([300])
    expect(amounts(line(off(300)), 5, upTo(4))).toEqual([400])
    expect(amounts(line(off(300)), 5, upTo(5))).toEqual([500])
    expect(amounts(line(off(300)), 5, upTo(5, { type: "buyget" }))).toEqual([300])
    const once = { application_method: { type: "percentage", allocation: "once", max_quantity: 5 } }
    expect(amounts(line(off(300)), 5, upTo(5, once))).toEqual([300])
    expect(amounts(line(off(300)), 2, upTo(2, once))).toEqual([200])
  })

  it("stays what it was for an added piece when the promotion is gone", () => {
    expect(amounts(line(off(374.625)), 4, [])).toEqual([374.625])
  })

  it("is nothing on a line that had none, or that is taken out", () => {
    expect(discountsOfPieces({ quantity: 3, adjustments: null }, 1, PERCENT)).toEqual([])
    expect(discountsOfPieces(line(off(300)), 0, PERCENT)).toEqual([])
  })
})
