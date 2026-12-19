import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { OrderWorkflowEvents } from "@medusajs/framework/utils"

import { notifyOrderPlaced } from "../lib/order-notifications"

// The emails of a new order (ADR 0139). Medusa's cart completion emits `order.placed` with the
// order's id once the order exists, on every way to an order: cash on delivery, Razorpay's confirm,
// its webhook and the job that finishes late payments. The shopper's confirmation and the
// operator's alert go out once each, under their keys. A send that fails throws: Medusa's event bus
// logs it, and the notification row stays failed, naming the order. Sentry's report of it comes
// with slice 79. The shipped, cancelled and refund emails have their own subscribers,
// order-shipped.ts, order-cancelled.ts and refund-initiated.ts; the delivered email comes with
// slice 73.
export default async function orderNotifications({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  await notifyOrderPlaced(container, event.data.id)
}

export const config: SubscriberConfig = { event: OrderWorkflowEvents.PLACED }
