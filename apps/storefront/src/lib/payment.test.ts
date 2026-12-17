import { CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { toPayments } from "./payment"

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
