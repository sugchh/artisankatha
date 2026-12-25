// The key of each email about an order or its payment: which email it is, then the record that makes
// it this one. Medusa sends nothing for a key it has sent (lib/send-email.ts), and the follow-up job
// tells by the key whether an email went (lib/follow-ups.ts). So a key that is out never changes: an
// order whose emails went under another key would get them a second time.

/** What stands before the id in a key, by the email's template. */
const KEYS = {
  /** Of the order. */
  "order-confirmed": "order-confirmed",
  "owner-new-order": "owner-order",
  "order-cancelled": "cancelled",
  /** Of the fulfilment. */
  "order-shipped": "shipped",
  /** Of the refund. */
  "refund-initiated": "refund",
  /** Of the payment attempt. */
  "payment-refunded-unavailable": "payment-refunded-unavailable",
} as const

/** An email that is owed because something happened to an order or to its payment. */
export type FollowUpEmail = keyof typeof KEYS

export function emailKey(email: FollowUpEmail, id: string): string {
  return `${KEYS[email]}:${id}`
}
