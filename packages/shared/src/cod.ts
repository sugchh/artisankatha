import { BUSINESS, type Business } from "./business"
import type { Paise } from "./money"

// Cash on delivery's rule for a bag, apart from the payment ids in payment.ts: a page that needs
// only an id then loads none of this (ADR 0031). The backend refuses a cash order on it (ADR 0100).

/** What the rule reads of a bag. */
export type CodBag = Readonly<{
  /** One entry per piece in the bag. */
  pieces: readonly Readonly<{ cod_eligible: boolean }>[]
  /** What the order comes to, delivery included, in paise. */
  amount_paise: number
}>

/** Why a bag can't be paid in cash. Each reason is a refusal code, with its sentence. */
export type CodRefusalReason = "cod_disabled" | "piece_not_eligible" | "order_over_limit"

export type CodOfferVerdict =
  Readonly<{ eligible: true }> | Readonly<{ eligible: false; reason: CodRefusalReason }>

/** Whether a bag may be paid in cash. The rules run in turn, and the first that fails names why. */
export function codBagOffer(bag: CodBag, business: Business = BUSINESS): CodOfferVerdict {
  if (!business.cod.enabled) return { eligible: false, reason: "cod_disabled" }
  if (!bag.pieces.every((piece) => piece.cod_eligible)) {
    return { eligible: false, reason: "piece_not_eligible" }
  }
  if (bag.amount_paise > business.cod.max_order_paise) {
    return { eligible: false, reason: "order_over_limit" }
  }
  return { eligible: true }
}

/** Whether an order of this total is within the cash limit. It may reach the limit, but not pass it. */
export function cashAllowed(total: Paise): boolean {
  return total <= BUSINESS.cod.max_order_paise
}
