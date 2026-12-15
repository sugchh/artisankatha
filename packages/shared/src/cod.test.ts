import { describe, expect, it } from "vitest"

import { BUSINESS, type Business } from "./business"
import { cashAllowed, codBagOffer } from "./cod"
import { paise } from "./money"

// The old cod.test.ts whole, and one case of the store's own for the limit the checkout reads. The
// bag's part of the cash-on-delivery offer: what the business record, the pieces and the order's
// amount decide before any PIN code is known. The backend refuses a cash order on it, after the
// courier's answer for the PIN code and the phone (apps/backend/src/lib/cash.ts).

const bag = {
  pieces: [{ cod_eligible: true }, { cod_eligible: true }],
  amount_paise: 149_900,
}

const off: Business = { ...BUSINESS, cod: { ...BUSINESS.cod, enabled: false } }

describe("codBagOffer", () => {
  it("offers cash on delivery to a bag of pieces that allow it, within the ceiling", () => {
    expect(codBagOffer(bag)).toEqual({ eligible: true })
  })

  it("is refused while the business record turns cash on delivery off", () => {
    expect(codBagOffer(bag, off)).toEqual({ eligible: false, reason: "cod_disabled" })
  })

  it("needs every piece to allow it, so one made-to-order piece refuses the bag", () => {
    expect(
      codBagOffer({ ...bag, pieces: [{ cod_eligible: true }, { cod_eligible: false }] })
    ).toEqual({ eligible: false, reason: "piece_not_eligible" })
  })

  it("stops at ₹5,000, which an order may reach but not pass", () => {
    expect(codBagOffer({ ...bag, amount_paise: 500_000 })).toEqual({ eligible: true })
    expect(codBagOffer({ ...bag, amount_paise: 500_001 })).toEqual({
      eligible: false,
      reason: "order_over_limit",
    })
  })

  it("names the first rule that fails, in 04 F.2's order", () => {
    expect(codBagOffer({ pieces: [{ cod_eligible: false }], amount_paise: 900_000 }, off)).toEqual({
      eligible: false,
      reason: "cod_disabled",
    })
    expect(codBagOffer({ pieces: [{ cod_eligible: false }], amount_paise: 900_000 })).toEqual({
      eligible: false,
      reason: "piece_not_eligible",
    })
  })
})

describe("cashAllowed", () => {
  it("reads the business record's ceiling, which an order may reach but not pass", () => {
    expect(cashAllowed(BUSINESS.cod.max_order_paise)).toBe(true)
    expect(cashAllowed(paise(BUSINESS.cod.max_order_paise + 1))).toBe(false)
  })
})
