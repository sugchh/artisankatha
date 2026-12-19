import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { FulfillmentWorkflowEvents } from "@medusajs/framework/utils"

import { notifyOrderShipped } from "../lib/order-notifications"

// The shipped email (ADR 0143). Medusa's `shipment.created` carries the fulfilment's id and the
// shipment's `no_notification`, which Admin's own Mark as shipped can set.
export default async function orderShipped({
  event,
  container,
}: SubscriberArgs<{ id: string; no_notification?: boolean }>) {
  if (event.data.no_notification) return
  await notifyOrderShipped(container, event.data.id)
}

export const config: SubscriberConfig = { event: FulfillmentWorkflowEvents.SHIPMENT_CREATED }
