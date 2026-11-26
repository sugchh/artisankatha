import { paise, type Paise } from "@artisankatha/shared"

import { CASH_ON_DELIVERY, type Payment } from "@/lib/payment"

/** The most that an order may come to when it is paid in cash: ₹5,000. */
export const CASH_LIMIT = paise(500_000)

/** The ways to pay for an order of this total. Cash is left out above its limit. */
export function waysToPay(payments: readonly Payment[], total: Paise): Payment[] {
  return payments.filter(({ id }) => id !== CASH_ON_DELIVERY || total <= CASH_LIMIT)
}
