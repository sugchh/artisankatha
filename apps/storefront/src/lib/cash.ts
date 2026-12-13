import { CASH_ON_DELIVERY, cashAllowed, codBagOffer, type Paise } from "@artisankatha/shared"

import type { Payment } from "@/lib/payment"
import type { PieceFacts } from "@/lib/piece"

/** The ways to pay for an order of this total. Cash is left out above its limit. */
export function waysToPay(payments: readonly Payment[], total: Paise): Payment[] {
  return payments.filter(({ id }) => id !== CASH_ON_DELIVERY || cashAllowed(total))
}

/**
 * Whether a bag may be paid in cash on delivery, by the shared rule the backend refuses a cash
 * order by (ADR 0114): cash on delivery switched on, every piece in the bag taking cash, and what
 * the order comes to within the limit. The drawer's note and the bag page's card both read it.
 */
export function bagCashOffer(
  total: Paise,
  facts: readonly Pick<PieceFacts, "cod_eligible">[]
): ReturnType<typeof codBagOffer> {
  return codBagOffer({ pieces: facts, amount_paise: total })
}

/** The bag drawer's cash note, for a bag that comes to this total and holds pieces of these facts. */
export function cashNote(total: Paise, facts: readonly Pick<PieceFacts, "cod_eligible">[]): string {
  return bagCashOffer(total, facts).eligible
    ? "Cash on delivery is available for this bag."
    : "Cash on delivery isn't offered for this bag."
}
