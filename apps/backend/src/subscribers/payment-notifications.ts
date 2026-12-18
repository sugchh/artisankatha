import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { notifyLateRefund } from "../lib/payment-notifications"
import { CHECKOUT_EVENTS } from "../modules/checkout/attempt"

// The shopper's email about a payment the store refunded (ADR 0138). The refund workflow emits the
// checkout's event once Razorpay has accepted the refund, and the shopper gets the email once, under
// its key. A send that fails throws: Medusa's event bus logs it, and the notification row stays
// failed, naming the attempt. Sentry's report of it comes with slice 79.
export default async function paymentNotifications({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  await notifyLateRefund(container, event.data.id)
}

export const config: SubscriberConfig = { event: CHECKOUT_EVENTS.refunded_unavailable }
