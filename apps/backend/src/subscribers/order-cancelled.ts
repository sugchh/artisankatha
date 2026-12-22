import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { OrderWorkflowEvents } from "@medusajs/framework/utils"

import { notifyOrderCancelled } from "../lib/order-notifications"
import { isLastTry } from "../lib/tries"

// The cancelled email (ADR 0144). Medusa's cancel emits `order.canceled` with the order's id once
// the order is cancelled and what was paid is refunded. An email that fails throws, so Medusa's
// event bus tries it again (src/lib/tries.ts).
export default async function orderCancelled({ event, container }: SubscriberArgs<{ id: string }>) {
  await notifyOrderCancelled(container, event.data.id, { lastTry: isLastTry(event) })
}

export const config: SubscriberConfig = { event: OrderWorkflowEvents.CANCELED }
