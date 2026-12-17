import type { RazorpayCheckoutFields, RazorpayCheckoutOptions } from "@artisankatha/shared"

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

/** What Razorpay's window hands the browser after a payment: the three fields it signed. */
export type Claim = RazorpayCheckoutFields

/** The handoff for the window from the payment attempt's Razorpay fields (ADR 0137). */
export function toHandoff(options: RazorpayCheckoutOptions, prefill: Handoff["prefill"]): Handoff {
  const { key_id: key, order_id, amount, currency } = options
  return { key, order_id, amount, currency, prefill }
}

// Razorpay's order and payment ids, and 64 hexadecimal digits: an HMAC made with SHA-256.
const ORDER_ID = /^order_[A-Za-z0-9]{1,32}$/
const PAYMENT_ID = /^pay_[A-Za-z0-9]{1,32}$/
const SIGNATURE = /^[0-9a-f]{64}$/

// The claim's three fields are checked here by hand, not with the shared RazorpayCheckoutFields:
// the checkout form, which the browser loads, imports this module, and the shared schema would
// bring zod and its eval into the page (ADR 0136). The backend checks the same fields with the
// shared schema.

/** The claim in what a browser sent, or null when it can't be one. */
export function askedClaim(sent: unknown): Claim | null {
  if (typeof sent !== "object" || sent === null) return null
  // The browser can send any object, so each field is checked before it counts as text.
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = sent as Record<
    string,
    unknown
  >
  if (typeof razorpay_order_id !== "string" || !ORDER_ID.test(razorpay_order_id)) return null
  if (typeof razorpay_payment_id !== "string" || !PAYMENT_ID.test(razorpay_payment_id)) return null
  if (typeof razorpay_signature !== "string" || !SIGNATURE.test(razorpay_signature)) return null
  // Three fields by name, and whatever else came is dropped.
  return { razorpay_order_id, razorpay_payment_id, razorpay_signature }
}
