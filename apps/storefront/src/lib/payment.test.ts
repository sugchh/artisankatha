import { CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { paymentSession, toPayments } from "./payment"

const ids = (providers: string[]) => toPayments(providers.map((id) => ({ id }))).map(({ id }) => id)

describe("toPayments", () => {
  it("puts Pay online before cash, whatever Medusa's order is", () => {
    expect(ids([CASH_ON_DELIVERY, RAZORPAY])).toEqual([RAZORPAY, CASH_ON_DELIVERY])
  })

  it("offers cash alone when the backend has no Razorpay", () => {
    expect(ids([CASH_ON_DELIVERY])).toEqual([CASH_ON_DELIVERY])
  })

  it("leaves out a provider that the store has no name for", () => {
    expect(ids(["pp_unknown", "constructor"])).toEqual([])
  })
})

describe("paymentSession", () => {
  const session = { id: "payses_1", provider_id: RAZORPAY, data: { amount: 84900 } }
  const cart = { payment_collection: { id: "pay_col_1", payment_sessions: [session] } }

  it("finds the cart's session with a provider, and the collection it is in", () => {
    expect(paymentSession(cart, RAZORPAY)).toEqual({ ...session, collectionId: "pay_col_1" })
  })

  it("finds none for another provider, or for a cart that nobody has started to pay for", () => {
    expect(paymentSession(cart, CASH_ON_DELIVERY)).toBeNull()
    expect(paymentSession({}, RAZORPAY)).toBeNull()
    expect(paymentSession({ payment_collection: { id: "pay_col_1" } }, RAZORPAY)).toBeNull()
  })
})
