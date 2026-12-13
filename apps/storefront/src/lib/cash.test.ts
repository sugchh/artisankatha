import { CASH_ON_DELIVERY, RAZORPAY, paise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { bagCashOffer, cashNote, waysToPay } from "./cash"
import { toPayments } from "./payment"

const both = toPayments([{ id: RAZORPAY }, { id: CASH_ON_DELIVERY }])
const cash = toPayments([{ id: CASH_ON_DELIVERY }])

const ids = (payments: typeof both, total: number) =>
  waysToPay(payments, paise(total)).map(({ id }) => id)

describe("waysToPay", () => {
  it("offers cash up to ₹5,000, which an order may reach but not pass", () => {
    expect(ids(both, 500_000)).toEqual([RAZORPAY, CASH_ON_DELIVERY])
    expect(ids(both, 500_001)).toEqual([RAZORPAY])
  })

  it("offers nothing above the limit when cash is the only way to pay", () => {
    expect(ids(cash, 500_001)).toEqual([])
  })
})

describe("cashNote", () => {
  it("offers cash for a bag within the limit whose every piece takes it", () => {
    expect(cashNote(paise(250_000), [])).toBe("Cash on delivery is available for this bag.")
    expect(cashNote(paise(250_000), [{ cod_eligible: true }])).toBe(
      "Cash on delivery is available for this bag."
    )
  })

  it("offers none past the limit, or when one piece takes no cash, as a made-to-order piece", () => {
    expect(cashNote(paise(500_001), [])).toBe("Cash on delivery isn't offered for this bag.")
    expect(cashNote(paise(250_000), [{ cod_eligible: true }, { cod_eligible: false }])).toBe(
      "Cash on delivery isn't offered for this bag."
    )
  })
})

describe("bagCashOffer", () => {
  it("names the first rule that refuses cash: a piece that takes none before the limit", () => {
    expect(bagCashOffer(paise(250_000), [{ cod_eligible: true }])).toEqual({ eligible: true })
    expect(bagCashOffer(paise(900_000), [{ cod_eligible: false }])).toEqual({
      eligible: false,
      reason: "piece_not_eligible",
    })
    expect(bagCashOffer(paise(900_000), [{ cod_eligible: true }])).toEqual({
      eligible: false,
      reason: "order_over_limit",
    })
  })
})
