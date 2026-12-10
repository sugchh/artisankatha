// The two ways to pay, by Medusa's ids for their providers. The backend sets them up, and the
// storefront offers them.

/** Cash on delivery: the store's own provider, in the backend's src/modules/cod (ADR 0100). */
export const CASH_ON_DELIVERY = "pp_cod_cod"
/** Razorpay: the store's own provider, in the backend's src/modules/razorpay (ADR 0010). */
export const RAZORPAY = "pp_razorpay_razorpay"
