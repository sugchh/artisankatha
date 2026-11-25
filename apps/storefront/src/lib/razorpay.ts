/** What the browser needs to open Razorpay's window. Nothing in it is a secret. */
export type Handoff = Readonly<{
  /** The key's id, the public half of the key. */
  key: string
  order_id: string
  /** In paise. Razorpay takes its own order's amount, and shows this one. */
  amount: number
  currency: "INR"
  /** The shopper's own details, so that they don't type them again. */
  prefill: Readonly<{ name: string; email: string; contact: string }>
}>

/** What Razorpay's window hands the browser after a payment. */
export type Claim = Readonly<{ razorpay_payment_id: string; razorpay_signature: string }>

/** What Medusa keeps of a payment session: an object of any shape. */
type SessionData = Readonly<Record<string, unknown>> | undefined

/** The handoff in a session's data, or null when the session isn't Razorpay's. */
export function toHandoff(data: SessionData, prefill: Handoff["prefill"]): Handoff | null {
  const { key_id: key, razorpay_order_id: order_id, amount } = data ?? {}
  if (typeof key !== "string" || typeof order_id !== "string" || typeof amount !== "number") {
    return null
  }
  return { key, order_id, amount, currency: "INR", prefill }
}

// Razorpay's payment id, and 64 hexadecimal digits: an HMAC made with SHA-256.
const PAYMENT_ID = /^pay_[A-Za-z0-9]{1,32}$/
const SIGNATURE = /^[0-9a-f]{64}$/

/** The claim in what a browser sent, or null when it can't be one. */
export function askedClaim(sent: unknown): Claim | null {
  if (typeof sent !== "object" || sent === null) return null
  // The browser can send any object, so each field is checked before it counts as text.
  const { razorpay_payment_id, razorpay_signature } = sent as Record<string, unknown>
  if (typeof razorpay_payment_id !== "string" || !PAYMENT_ID.test(razorpay_payment_id)) return null
  if (typeof razorpay_signature !== "string" || !SIGNATURE.test(razorpay_signature)) return null
  // Two fields by name, and whatever else came is dropped.
  return { razorpay_payment_id, razorpay_signature }
}
