import { createHmac, timingSafeEqual } from "node:crypto"

/** What Razorpay's window hands the browser after a payment, beside the order's id. */
export type Claim = Readonly<{ razorpay_payment_id: string; razorpay_signature: string }>

/** True when Razorpay signed this payment of this order. Only Razorpay and the store have the secret. */
export function isSigned(orderId: string, claim: Claim, keySecret: string): boolean {
  const signed = `${orderId}|${claim.razorpay_payment_id}`
  const expected = createHmac("sha256", keySecret).update(signed).digest()
  const given = Buffer.from(claim.razorpay_signature, "hex")
  return given.length === expected.length && timingSafeEqual(given, expected)
}
