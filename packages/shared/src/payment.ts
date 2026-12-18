// The two ways to pay, by Medusa's ids for their providers. The backend sets them up, and the
// storefront offers them.

/** Cash on delivery: the store's own provider, in the backend's src/modules/cod (ADR 0100). */
export const CASH_ON_DELIVERY = "pp_cod_cod"
/** Razorpay: the store's own provider, in the backend's src/modules/razorpay (ADR 0010). */
export const RAZORPAY = "pp_razorpay_razorpay"

/** The store's two ways to pay, by the names its order view uses. */
export const PAYMENT_PROVIDERS = ["razorpay", "cod"] as const
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number]

/** Medusa's id for each way to pay's provider. */
export const PAYMENT_PROVIDER_IDS: Readonly<Record<PaymentProvider, string>> = {
  razorpay: RAZORPAY,
  cod: CASH_ON_DELIVERY,
}

/** How an order names the way it was paid, never by its provider's id: the order emails say so. */
export const PAYMENT_METHOD_NAMES: Readonly<Record<PaymentProvider, string>> = {
  razorpay: "Online payment",
  cod: "Cash on delivery",
}
