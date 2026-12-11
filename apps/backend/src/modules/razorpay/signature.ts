import { createHmac, timingSafeEqual } from "node:crypto"

/** The header that holds Razorpay's signature of a webhook delivery. */
export const WEBHOOK_SIGNATURE_HEADER = "x-razorpay-signature"

/** What Razorpay's window hands the browser after a payment, beside the order's id. */
export type Claim = Readonly<{ razorpay_payment_id: string; razorpay_signature: string }>

/** True when Razorpay signed this payment of this order. Only Razorpay and the store have the secret. */
export function isSigned(orderId: string, claim: Claim, keySecret: string): boolean {
  return sameHmac(claim.razorpay_signature, keySecret, `${orderId}|${claim.razorpay_payment_id}`)
}

/**
 * The delivery's bytes when Razorpay signed them with the webhook's secret, or null. The signature
 * is over the bytes as they came: the same JSON written another way is another body. Medusa's route
 * keeps the bytes as a Buffer, and its event bus hands them back as text.
 */
export function signedBody(
  rawBody: unknown,
  headers: Readonly<Record<string, unknown>>,
  webhookSecret: string | undefined
): Buffer | null {
  const raw = Buffer.isBuffer(rawBody)
    ? rawBody
    : typeof rawBody === "string"
      ? Buffer.from(rawBody)
      : null
  const header = headers[WEBHOOK_SIGNATURE_HEADER]
  const signature = Array.isArray(header) ? header[0] : header
  if (!raw || !webhookSecret || typeof signature !== "string") return null
  return sameHmac(signature, webhookSecret, raw) ? raw : null
}

/**
 * Compares Razorpay's hex text as text, in constant time, so the time taken tells nothing about the
 * right signature. (Read as hex, a 65th character would be dropped and the signature still pass.)
 */
function sameHmac(signature: string, secret: string, signed: string | Buffer): boolean {
  const expected = Buffer.from(createHmac("sha256", secret).update(signed).digest("hex"))
  const given = Buffer.from(signature)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
