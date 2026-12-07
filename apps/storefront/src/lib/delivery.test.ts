import { paise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import {
  StoreOption,
  formatFee,
  freeDelivery,
  orderSums,
  orderTotal,
  toDelivery,
  type Delivery,
} from "./delivery"

// The free price that set-up-delivery writes: nothing for pieces that come to ₹1,500 or more.
const FREE_FROM_1500 = { attribute: "item_total", operator: "gte", value: "1500" }

describe("toDelivery", () => {
  it("keeps the id and the name, and the fee in paise", () => {
    expect(toDelivery([{ id: "so_1", name: "Standard delivery", amount: 99, prices: [] }])).toEqual(
      { id: "so_1", name: "Standard delivery", fee: 9900, freeFrom: null }
    )
  })

  it("reads the sum that delivery is free from, out of the option's free price and its one rule", () => {
    const option = {
      id: "so_1",
      name: "Standard delivery",
      amount: 99,
      prices: [
        { amount: 99, currency_code: "inr", price_rules: [] },
        { amount: 0, currency_code: "inr", price_rules: [FREE_FROM_1500] },
      ],
    }

    expect(toDelivery([option])?.freeFrom).toBe(150000)
  })

  it("reads no free sum from a price that is not nought, not in rupees, or has another rule", () => {
    const prices = [
      { amount: 49, currency_code: "inr", price_rules: [FREE_FROM_1500] },
      { amount: 0, currency_code: "usd", price_rules: [FREE_FROM_1500] },
      { amount: 0, currency_code: "inr", price_rules: [{ ...FREE_FROM_1500, operator: "lt" }] },
      {
        amount: 0,
        currency_code: "inr",
        price_rules: [FREE_FROM_1500, { attribute: "total_weight", operator: "lte", value: "2" }],
      },
    ]

    expect(toDelivery([{ id: "so_1", name: "Standard", amount: 99, prices }])?.freeFrom).toBeNull()
  })

  it("keeps the fee when a free price's sum is no amount, or the prices can't be read", () => {
    const huge = [
      { amount: 0, currency_code: "inr", price_rules: [{ ...FREE_FROM_1500, value: "1e+21" }] },
    ]
    const unread = StoreOption.parse({ id: "so_1", name: "Standard", amount: 99, prices: "none" })

    expect(toDelivery([{ id: "so_1", name: "Standard", amount: 99, prices: huge }])).toMatchObject({
      fee: 9900,
      freeFrom: null,
    })
    expect(toDelivery([unread])).toMatchObject({ fee: 9900, freeFrom: null })
  })

  it("answers null when Medusa offers no way to deliver", () => {
    expect(toDelivery([])).toBeNull()
  })

  it("refuses an option without an amount, so that a delivery is never free by accident", () => {
    const option = { id: "so_1", name: "Standard delivery", amount: Number.NaN, prices: [] }

    expect(() => toDelivery([option])).toThrow(TypeError)
  })
})

describe("formatFee", () => {
  it.each([
    [9900, "₹99"],
    [0, "Free"],
  ])("shows %i paise as %s", (fee, text) => {
    expect(formatFee(paise(fee))).toBe(text)
  })
})

describe("orderTotal", () => {
  it("adds the fee to the pieces", () => {
    expect(orderTotal(paise(75000), paise(9900))).toBe(84900)
  })
})

describe("orderSums", () => {
  const standard: Delivery = {
    id: "so_1",
    name: "Standard delivery",
    fee: paise(9900),
    freeFrom: paise(150000),
  }

  it("sums the pieces and Medusa's fee, and says what is left to free delivery", () => {
    expect(orderSums(paise(125000), standard)).toEqual({
      rows: [
        { label: "Subtotal", amount: "₹1,250" },
        { label: "Delivery", amount: "₹99" },
      ],
      total: { label: "Total", amount: "₹1,349" },
      note: "Add ₹250 more for free delivery.",
    })
  })

  it("says Free in the delivery's row, and nothing more, once delivery is free", () => {
    const sums = orderSums(paise(769000), { ...standard, fee: paise(0) })

    expect(sums.rows[1]).toEqual({ label: "Delivery", amount: "Free" })
    expect(sums.total).toEqual({ label: "Total", amount: "₹7,690" })
    expect(sums.note).toBeNull()
  })

  it("says nothing of free delivery when Medusa never makes it free, or still charges past the sum", () => {
    expect(orderSums(paise(125000), { ...standard, freeFrom: null }).note).toBeNull()
    expect(orderSums(paise(150000), standard).note).toBeNull()
  })

  it("shows the subtotal alone, with no total and no note, while Medusa offers no way to deliver", () => {
    expect(orderSums(paise(125000), null)).toEqual({
      rows: [{ label: "Subtotal", amount: "₹1,250" }],
      total: null,
      note: null,
    })
  })
})

// The old freeDeliveryLine's case, from Medusa's option rather than the business record (ADR 0084):
// the bag page's summary and the bag drawer both say it.
describe("freeDelivery", () => {
  const standard: Delivery = {
    id: "so_1",
    name: "Standard delivery",
    fee: paise(9900),
    freeFrom: paise(150000),
  }

  it("names what is left to the sum, then says delivery is free", () => {
    expect(freeDelivery(paise(29100), standard)).toEqual({
      text: "Add ₹1,209 more for free delivery.",
      met: false,
    })
    for (const subtotal of [150000, 519000]) {
      expect(freeDelivery(paise(subtotal), { ...standard, fee: paise(0) })).toEqual({
        text: "Your bag now gets free delivery.",
        met: true,
      })
    }
  })

  it("promises nothing when Medusa never makes it free, or still charges past the sum", () => {
    expect(freeDelivery(paise(125000), { ...standard, freeFrom: null })).toBeNull()
    expect(freeDelivery(paise(150000), standard)).toBeNull()
  })
})
