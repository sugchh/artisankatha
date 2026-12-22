import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { notifyLateRefund } from "../lib/payment-notifications"
import { isLastTry } from "../lib/tries"
import { CHECKOUT_EVENTS } from "../modules/checkout/attempt"

// The shopper's email about a payment the store refunded (ADR 0138). The refund workflow emits the
// checkout's event once Razorpay has accepted the refund, and the shopper gets the email once, under
// its key. An email that fails throws, so Medusa's event bus tries it again (src/lib/tries.ts).
export default async function paymentNotifications({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  await notifyLateRefund(container, event.data.id, { lastTry: isLastTry(event) })
}

export const config: SubscriberConfig = { event: CHECKOUT_EVENTS.refunded_unavailable }
