import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { PaymentEvents } from "@medusajs/framework/utils"

import { notifyRefunds } from "../lib/order-notifications"

// The refund email of an order (ADR 0144), on Admin's Refund's `payment.refunded`. A send that
// fails throws: Medusa's event bus logs it and doesn't retry, and the notification row stays
// failed, naming the refund.
export default async function refundInitiated({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  await notifyRefunds(container, event.data.id)
}

export const config: SubscriberConfig = { event: PaymentEvents.REFUNDED }
