import {
  BUSINESS,
  codBagOffer,
  normalizeIndianMobile,
  type Business,
  type CodBag,
  type CodOfferVerdict,
  type DeliveryPromise,
} from "@artisankatha/shared"

// The cash rules over the courier's answer, in the order they run. First the bag's own, the shared
// codBagOffer that the bag and the checkout read too: the business record offers cash on
// delivery, every piece allows it, and the total is within the ceiling. Then a courier collects
// cash at the delivery PIN code, and a courier that can't be asked vouches for nothing, so cash
// waits. Then the phone is an Indian mobile number the operator can confirm the order on. The
// first rule that fails names the reason the shopper reads. The offer is every rule but the
// phone's: the delivery check asks it while the shopper is still typing, before anything is saved.

/**
 * The courier's answer for a delivery PIN code, as the cash rules read it: served, with whether a
 * courier collects cash there and the promise; unserved; or unavailable while the courier can't be
 * asked (serviceability.ts asks it). Whether the store offers cash at all is codOffer's to say.
 */
export type ServiceabilityAnswer = Readonly<
  | { outcome: "served"; cod_available: boolean; promise: DeliveryPromise | null }
  | { outcome: "unserved" | "unavailable"; cod_available: false; promise: null }
>

export type CodOfferInput = CodBag &
  Readonly<{
    /** The courier's answer for the delivery PIN code, asked just now. */
    serviceability: ServiceabilityAnswer
  }>

export type CodEligibilityInput = CodOfferInput & Readonly<{ phone: string | null }>

/** Whether the bag is offered cash on delivery: every rule but the phone's. */
export function codOffer(input: CodOfferInput, business: Business = BUSINESS): CodOfferVerdict {
  const bag = codBagOffer(input, business)
  if (!bag.eligible) return bag
  if (input.serviceability.outcome === "unavailable") {
    return { eligible: false, reason: "serviceability_unavailable" }
  }
  if (!input.serviceability.cod_available) {
    return { eligible: false, reason: "cod_unavailable_at_pincode" }
  }
  return { eligible: true }
}

/** Whether the order may be paid in cash: the offer, and the phone to confirm it on. */
export function codEligibility(
  input: CodEligibilityInput,
  business: Business = BUSINESS
): CodOfferVerdict {
  const offer = codOffer(input, business)
  if (!offer.eligible) return offer
  if (!input.phone || normalizeIndianMobile(input.phone) === null) {
    return { eligible: false, reason: "phone_invalid" }
  }
  return { eligible: true }
}
