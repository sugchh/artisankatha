import { CASH_ON_DELIVERY, cashAllowed, type Paise } from "@artisankatha/shared"

import type { Payment } from "@/lib/payment"

/** The ways to pay for an order of this total. Cash is left out above its limit. */
export function waysToPay(payments: readonly Payment[], total: Paise): Payment[] {
  return payments.filter(({ id }) => id !== CASH_ON_DELIVERY || cashAllowed(total))
}

/**
 * Whether cash on delivery is offered for an order of this total, in a sentence: the bag drawer's
 * note, on the same rule as the checkout's ways to pay. Whether every piece allows it comes with
 * the pieces' facts, slice 28: no piece is made to order before then.
 */
export function cashNote(total: Paise): string {
  return cashAllowed(total)
    ? "Cash on delivery is available for this bag."
    : "Cash on delivery isn't offered for this bag."
}
