import {
  fixedDeliveryDiscount,
  moreFixedDeliveryDiscount,
  piecePricePaise,
  taxExclusiveDiscount,
  type SavedPromotion,
} from "../context"

// One piece's tax-inclusive price after its line's discount, the price the
// apparel threshold judges (04 C.4). Medusa keeps a line's discounts as
// adjustments on the whole line, in rupees; the store's promotions are
// tax-inclusive like its prices (04 C.3), and a tax-exclusive one would need
// the very rate this price decides, so it is refused (ADR-91).
describe("piecePricePaise", () => {
  it("is the unit price in paise when the line has no discount", () => {
    expect(piecePricePaise({ id: "item_1", quantity: 2, unit_price: 2999, adjustments: [] })).toBe(
      299900
    )
  })

  it("spreads the line's tax-inclusive discount over its pieces", () => {
    // Two ₹2,999 sarees with ₹898 off the line: ₹2,550 a piece.
    expect(
      piecePricePaise({
        id: "item_1",
        quantity: 2,
        unit_price: 2999,
        adjustments: [{ amount: 898, is_tax_inclusive: true }],
      })
    ).toBe(255000)
  })

  it("rounds a share that falls between paise half up", () => {
    // Three ₹1,499 pieces at 12.5% off: ₹562.125 off the line, ₹56,213 paise
    // at the one rounding point, ₹1,311.6233 a piece.
    expect(
      piecePricePaise({
        id: "item_1",
        quantity: 3,
        unit_price: 1499,
        adjustments: [{ amount: 562.125, is_tax_inclusive: true }],
      })
    ).toBe(131162)
  })

  it("refuses a tax-exclusive discount rather than misread it", () => {
    expect(() =>
      piecePricePaise({
        id: "item_1",
        quantity: 1,
        unit_price: 2700,
        adjustments: [{ amount: 73, is_tax_inclusive: false }],
      })
    ).toThrow(/item_1.*tax-exclusive/)
  })
})

// The promotions whose discounts piecePricePaise would refuse, which Admin
// refuses when the operator saves them (ADR-117). Since Medusa 2.23 a Buy X
// Get Y discount includes taxes when its promotion does, so the owner chose
// one rule for every type (ADR 0117): the old case that named every Buy X
// Get Y promotion now judges it by its flag.
describe("taxExclusiveDiscount", () => {
  const monsoon = (overrides: Partial<SavedPromotion>): SavedPromotion => ({
    code: "MONSOON",
    is_tax_inclusive: true,
    application_method: { target_type: "items" },
    ...overrides,
  })

  it("passes a discount on the pieces or the order that includes taxes", () => {
    expect(taxExclusiveDiscount(monsoon({}))).toBeUndefined()
    expect(
      taxExclusiveDiscount(monsoon({ application_method: { target_type: "order" } }))
    ).toBeUndefined()
  })

  it("names a discount on the pieces or the order that does not include taxes", () => {
    expect(taxExclusiveDiscount(monsoon({ is_tax_inclusive: false }))).toBe(
      "Promotion MONSOON does not include taxes"
    )
    expect(
      taxExclusiveDiscount(
        monsoon({ is_tax_inclusive: false, application_method: { target_type: "order" } })
      )
    ).toBe("Promotion MONSOON does not include taxes")
  })

  it("judges a Buy X Get Y promotion by whether it includes taxes, as any other", () => {
    const buyGet = { ...monsoon({}), type: "buyget" }
    expect(taxExclusiveDiscount(buyGet)).toBeUndefined()
    expect(taxExclusiveDiscount({ ...buyGet, is_tax_inclusive: false })).toBe(
      "Promotion MONSOON does not include taxes"
    )
  })

  it("passes free delivery, whose discount the pieces' prices never read", () => {
    expect(
      taxExclusiveDiscount(
        monsoon({
          is_tax_inclusive: false,
          application_method: { target_type: "shipping_methods" },
        })
      )
    ).toBeUndefined()
  })
})

// The store's own (ADR 0194).
describe("fixedDeliveryDiscount", () => {
  const off = (type: string, target_type: string): SavedPromotion => ({
    code: "MONSOON",
    is_tax_inclusive: false,
    application_method: { type, target_type },
  })

  it("names a fixed amount off the delivery, which Medusa takes off before GST", () => {
    expect(fixedDeliveryDiscount(off("fixed", "shipping_methods"))).toBe(
      "Promotion MONSOON takes a fixed amount off the delivery"
    )
  })

  it("passes a part of the delivery in percent, all of it too, and any amount off the pieces", () => {
    expect(fixedDeliveryDiscount(off("percentage", "shipping_methods"))).toBeUndefined()
    expect(fixedDeliveryDiscount(off("fixed", "items"))).toBeUndefined()
    expect(fixedDeliveryDiscount(off("fixed", "order"))).toBeUndefined()
  })
})

// The store's own (ADR 0194): one from before the refusal can be ended, and never comes back.
describe("moreFixedDeliveryDiscount", () => {
  const forty = { target_type: "shipping_methods", type: "fixed", value: 40 }
  const old = (over: Partial<SavedPromotion> = {}): SavedPromotion => ({
    ...{ code: "OLDFORTY", is_tax_inclusive: true, status: "active", application_method: forty },
    ...over,
  })
  const worth = (value: number, over = {}) =>
    old({ application_method: { ...forty, value, ...over } })
  const REFUSED = "Promotion OLDFORTY takes a fixed amount off the delivery"

  it.each([
    ["is ended", old(), old({ status: "inactive" })],
    ["is renamed", old(), old({ code: "OLDER" })],
    ["is made smaller", old(), worth(30)],
    ["is changed while it is off", old({ status: "inactive" }), old({ status: "inactive" })],
    ["becomes a percentage", old(), worth(100, { type: "percentage" })],
    ["was never one", worth(10, { type: "percentage" }), worth(20, { type: "percentage" })],
  ])("passes one that %s", (_what, before, after) => {
    expect(moreFixedDeliveryDiscount(before, after)).toBeUndefined()
  })

  it.each([
    ["makes one of a percentage", worth(40, { type: "percentage" }), old()],
    ["makes one of a discount on the pieces", worth(40, { target_type: "items" }), old()],
    ["makes one bigger", old(), worth(41)],
    ["starts one again", old({ status: "inactive" }), old()],
    ["starts one from a draft, though smaller", old({ status: "draft" }), worth(30)],
  ])("refuses an update that %s", (_what, before, after) => {
    expect(moreFixedDeliveryDiscount(before, after)).toBe(REFUSED)
  })
})
