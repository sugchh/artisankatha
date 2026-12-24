import { BUSINESS, type Business } from "@artisankatha/shared"

import {
  codEligibility,
  codOffer,
  type CodEligibilityInput,
  type ServiceabilityAnswer,
} from "../cod-offer"

// The old store's checkout/__tests__/cod.unit.spec.ts whole, beside the cash rule in lib. The cash
// rules as one function over what the placement has read: the business record, the pieces' facts,
// the amount, the phone and the courier's answer for the delivery PIN. Each failed rule names its
// reason, in the order the rules run. The offer is the same rules without the phone's, for the PIN
// lookup that runs before the phone is saved.

const served: ServiceabilityAnswer = { outcome: "served", cod_available: true, promise: null }

const eligible: CodEligibilityInput = {
  pieces: [{ cod_eligible: true }, { cod_eligible: true }],
  amount_paise: 149_900,
  phone: "+919876543210",
  serviceability: served,
}

const off: Business = { ...BUSINESS, cod: { ...BUSINESS.cod, enabled: false } }

describe("codEligibility", () => {
  it("offers cash on delivery to an eligible bag", () => {
    expect(codEligibility(eligible)).toEqual({ eligible: true })
  })

  it("is refused while the business record turns cash on delivery off", () => {
    expect(codEligibility(eligible, off)).toEqual({ eligible: false, reason: "cod_disabled" })
  })

  it("needs every piece to offer it", () => {
    expect(
      codEligibility({ ...eligible, pieces: [{ cod_eligible: true }, { cod_eligible: false }] })
    ).toEqual({ eligible: false, reason: "piece_not_eligible" })
  })

  it("stops at the business record's ceiling, which an order may reach but not pass", () => {
    const ceiling = BUSINESS.cod.max_order_paise
    expect(codEligibility({ ...eligible, amount_paise: ceiling })).toEqual({ eligible: true })
    expect(codEligibility({ ...eligible, amount_paise: ceiling + 1 })).toEqual({
      eligible: false,
      reason: "order_over_limit",
    })
  })

  it("needs the courier to collect cash at the PIN, and fails closed while it cannot be asked", () => {
    expect(
      codEligibility({
        ...eligible,
        serviceability: { outcome: "served", cod_available: false, promise: null },
      })
    ).toEqual({ eligible: false, reason: "cod_unavailable_at_pincode" })
    expect(
      codEligibility({
        ...eligible,
        serviceability: { outcome: "unserved", cod_available: false, promise: null },
      })
    ).toEqual({ eligible: false, reason: "cod_unavailable_at_pincode" })
    expect(
      codEligibility({
        ...eligible,
        serviceability: { outcome: "unavailable", cod_available: false, promise: null },
      })
    ).toEqual({ eligible: false, reason: "serviceability_unavailable" })
  })

  it("needs an Indian mobile number to confirm the order on", () => {
    for (const phone of [null, "", "12345", "+14155550100", "+915876543210"]) {
      expect(codEligibility({ ...eligible, phone })).toEqual({
        eligible: false,
        reason: "phone_invalid",
      })
    }
    expect(codEligibility({ ...eligible, phone: "098765 43210" })).toEqual({ eligible: true })
  })

  it("offers cash on delivery before the phone is known, and leaves the phone to the placement", () => {
    const { phone: _phone, ...unsaid } = eligible
    expect(codOffer(unsaid)).toEqual({ eligible: true })
    expect(codOffer({ ...unsaid, amount_paise: BUSINESS.cod.max_order_paise + 1 })).toEqual({
      eligible: false,
      reason: "order_over_limit",
    })
    expect(codEligibility({ ...unsaid, phone: null })).toEqual({
      eligible: false,
      reason: "phone_invalid",
    })
  })

  it("names the first rule that fails, in the order 04 F.2 lists them", () => {
    const everything = {
      pieces: [{ cod_eligible: false }],
      amount_paise: BUSINESS.cod.max_order_paise + 1,
      phone: null,
      serviceability: { outcome: "unavailable", cod_available: false, promise: null },
    } as const
    expect(codEligibility(everything, off)).toMatchObject({ reason: "cod_disabled" })
    expect(codEligibility(everything)).toMatchObject({ reason: "piece_not_eligible" })
    expect(codEligibility({ ...everything, pieces: [] })).toMatchObject({
      reason: "order_over_limit",
    })
    expect(codEligibility({ ...everything, pieces: [], amount_paise: 100 })).toMatchObject({
      reason: "serviceability_unavailable",
    })
  })

  // The store's own (ADR 0195).
  it("says that enough cash orders are on their way, after the bag's own rules and before the courier's", () => {
    const full = { ...eligible, cash_full: true }
    const away: ServiceabilityAnswer = {
      ...{ outcome: "unavailable", cod_available: false, promise: null },
    }
    expect(codOffer(full)).toEqual({ eligible: false, reason: "cash_orders_open" })
    expect(codOffer({ ...full, serviceability: away })).toMatchObject({
      reason: "cash_orders_open",
    })
    expect(codOffer({ ...full, pieces: [{ cod_eligible: false }] })).toMatchObject({
      reason: "piece_not_eligible",
    })
  })
})
