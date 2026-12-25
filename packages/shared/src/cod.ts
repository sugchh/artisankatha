import { BUSINESS, type Business } from "./business"
import type { ErrorCode } from "./errors"
import type { Paise } from "./money"

// Cash on delivery's rule for a bag, apart from the payment ids in payment.ts: a page that needs
// only an id then loads none of this (ADR 0031). The backend refuses a cash order on it (ADR 0100),
// and adds the courier's answer for the delivery PIN code and the phone to confirm the order on.

/** What the rule reads of a bag. */
export type CodBag = Readonly<{
  /** One entry per piece in the bag. */
  pieces: readonly Readonly<{ cod_eligible: boolean }>[]
  /** What the order comes to, delivery included, in paise. */
  amount_paise: number
}>

/**
 * Why an order can't be paid in cash, in the order the rules run: the bag's own three, then the cash
 * orders that are still on their way (ADR 0195), then the courier's two for the PIN code, then the
 * phone's. Each reason is a refusal code, with its
 * sentence.
 */
export const COD_REFUSAL_REASONS = [
  "cod_disabled",
  "piece_not_eligible",
  "order_over_limit",
  "cash_orders_open",
  "cod_unavailable_at_pincode",
  "serviceability_unavailable",
  "phone_invalid",
] as const satisfies readonly ErrorCode[]

export type CodRefusalReason = (typeof COD_REFUSAL_REASONS)[number]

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
