import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { OrderWorkflowEvents } from "@medusajs/framework/utils"

import { notifyOrderCancelled } from "../lib/order-notifications"

// The cancelled email (ADR 0144). Medusa's cancel emits `order.canceled` with the order's id once
// the order is cancelled and what was paid is refunded. A send that fails throws: Medusa's event
// bus logs it and doesn't retry, and the notification row stays failed, naming the order.
export default async function orderCancelled({ event, container }: SubscriberArgs<{ id: string }>) {
  await notifyOrderCancelled(container, event.data.id)
}

export const config: SubscriberConfig = { event: OrderWorkflowEvents.CANCELED }
