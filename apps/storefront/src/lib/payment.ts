import { CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"

/** A way to pay: Medusa's id for its provider. */
export type Payment = Readonly<{ id: string }>

// The providers the store has a card for at the checkout, in the order that a shopper reads.
const PROVIDERS = [RAZORPAY, CASH_ON_DELIVERY] as const

/** The ways to pay that Medusa offers and the store has a card for, in the store's order. */
export function toPayments(providers: readonly Payment[]): Payment[] {
  return PROVIDERS.flatMap((id) => (providers.some((offered) => offered.id === id) ? [{ id }] : []))
}
