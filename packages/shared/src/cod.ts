import { paise, type Paise } from "./money"

// Cash on delivery's rule, apart from the payment ids in payment.ts: a page that needs only an id
// then loads none of this (ADR 0031).

/** The most that an order may come to when it is paid in cash: ₹5,000. */
export const CASH_LIMIT = paise(500_000)

/** Whether an order of this total may be paid in cash. It may reach the limit, but not pass it. */
export function cashAllowed(total: Paise): boolean {
  return total <= CASH_LIMIT
}
