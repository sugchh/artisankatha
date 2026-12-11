import { CASH_ON_DELIVERY, RAZORPAY, type PaymentProvider } from "@artisankatha/shared"
import { z } from "zod"

/** A way to pay: Medusa's id for its provider, and its name as a choice. */
export type Payment = Readonly<{ id: string; choice: string }>

// The store names a provider before a shopper can choose it, in the order that a shopper reads.
const WAYS: readonly Payment[] = [
  { id: RAZORPAY, choice: "Pay online" },
  { id: CASH_ON_DELIVERY, choice: "Cash on delivery" },
]

/** How an order's page names the way it was paid. */
export const PAYMENT_NAMES: Readonly<Record<PaymentProvider, string>> = {
  razorpay: "Online payment",
  cod: "Cash on delivery",
}

/** The ways to pay that Medusa offers and the store has a name for, in the store's order. */
export function toPayments(providers: readonly Readonly<{ id: string }>[]): Payment[] {
  return WAYS.filter((way) => providers.some(({ id }) => id === way.id))
}

/** The part of a Store API cart that says how far its payment is. */
export const StorePaymentCart = z.object({
  payment_collection: z
    .object({
      id: z.string(),
      payment_sessions: z
        .array(
          z.object({
            id: z.string(),
            provider_id: z.string(),
            data: z.record(z.string(), z.unknown()).optional(),
          })
        )
        .nullish(),
    })
    .nullish(),
})

type StorePaymentCart = z.infer<typeof StorePaymentCart>

/** What a cart's read asks for, so that `paymentSession` finds the session. */
export const SESSION_FIELDS = [
  "payment_collection.id",
  "payment_collection.payment_sessions.id",
  "payment_collection.payment_sessions.provider_id",
  "payment_collection.payment_sessions.data",
]

/** A cart's payment session with a provider, or null. Medusa drops it when the total changes. */
export function paymentSession(cart: StorePaymentCart, providerId: string) {
  const collection = cart.payment_collection
  const session = collection?.payment_sessions?.find((one) => one.provider_id === providerId)
  return collection && session ? { ...session, collectionId: collection.id } : null
}
