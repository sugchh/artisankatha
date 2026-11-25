/** Razorpay: the store's own payment provider at the backend, and a window in the browser. */
export const RAZORPAY = "pp_razorpay_razorpay"
/** Cash on delivery: Medusa's own payment provider, which moves no money. */
export const CASH_ON_DELIVERY = "pp_system_default"

/** A way to pay: Medusa's id for its provider, its name as a choice, and its name on an order. */
export type Payment = Readonly<{ id: string; choice: string; record: string }>

// The store names a provider before a shopper can choose it, in the order that a shopper reads.
const WAYS: readonly Payment[] = [
  { id: RAZORPAY, choice: "Pay online", record: "Paid online" },
  { id: CASH_ON_DELIVERY, choice: "Cash on delivery", record: "Cash on delivery" },
]

/** The ways to pay that Medusa offers and the store has a name for, in the store's order. */
export function toPayments(providers: readonly Readonly<{ id: string }>[]): Payment[] {
  return WAYS.filter((way) => providers.some(({ id }) => id === way.id))
}

/** The part of a Store API cart that says how far its payment is. */
type StoreCart = Readonly<{ payment_collection?: StoreCollection | null }>
type StoreCollection = Readonly<{ id: string; payment_sessions?: readonly StoreSession[] | null }>
type StoreSession = Readonly<{
  id: string
  provider_id: string
  data?: Readonly<Record<string, unknown>>
}>

/** What a cart's read asks for, so that `paymentSession` finds the session. */
export const SESSION_FIELDS = [
  "payment_collection.id",
  "payment_collection.payment_sessions.id",
  "payment_collection.payment_sessions.provider_id",
  "payment_collection.payment_sessions.data",
]

/** A cart's payment session with a provider, or null. Medusa drops it when the total changes. */
export function paymentSession(cart: StoreCart, providerId: string) {
  const collection = cart.payment_collection
  const session = collection?.payment_sessions?.find((one) => one.provider_id === providerId)
  return collection && session ? { ...session, collectionId: collection.id } : null
}
