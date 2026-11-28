// The two ways to pay, by Medusa's ids for their providers. The backend sets them up, and the
// storefront offers them.

/** Cash on delivery: Medusa's own payment provider, which moves no money (ADR 0008). */
export const CASH_ON_DELIVERY = "pp_system_default"
/** Razorpay: the store's own provider, in the backend's src/modules/razorpay (ADR 0010). */
export const RAZORPAY = "pp_razorpay_razorpay"
