import { paise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { waysToPay } from "./cash"
import { CASH_ON_DELIVERY, RAZORPAY, toPayments } from "./payment"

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
