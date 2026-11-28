import { CASH_ON_DELIVERY, cashAllowed, type Paise } from "@artisankatha/shared"

import type { Payment } from "@/lib/payment"

/** The ways to pay for an order of this total. Cash is left out above its limit. */
export function waysToPay(payments: readonly Payment[], total: Paise): Payment[] {
  return payments.filter(({ id }) => id !== CASH_ON_DELIVERY || cashAllowed(total))
}
