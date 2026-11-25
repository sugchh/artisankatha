import { describe, expect, it } from "vitest"

import { CASH_ON_DELIVERY, toPayment } from "./payment"

describe("toPayment", () => {
  it("names cash on delivery when Medusa offers it", () => {
    expect(toPayment([{ id: CASH_ON_DELIVERY }])).toEqual({
      id: "pp_system_default",
      name: "Cash on delivery",
    })
  })

  it("leaves out a provider that the store has no name for", () => {
    expect(toPayment([{ id: "pp_unknown" }, { id: CASH_ON_DELIVERY }])?.name).toBe(
      "Cash on delivery"
    )
    expect(toPayment([{ id: "pp_unknown" }])).toBeNull()
  })

  it("answers null when Medusa offers no way to pay", () => {
    expect(toPayment([])).toBeNull()
  })

  it("takes no name from an object's own machinery", () => {
    expect(toPayment([{ id: "constructor" }])).toBeNull()
  })
})
