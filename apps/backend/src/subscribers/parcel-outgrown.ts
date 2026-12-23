import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { OrderEditWorkflowEvents, OrderWorkflowEvents } from "@medusajs/framework/utils"

import { tellOfOutgrownParcel } from "../lib/parcel-outgrown"

// An order that was edited, or whose address was corrected, once its parcel was booked (ADR 0171): the
// operator is told what the courier has. One that fails throws, so Medusa's event bus tries it again
// (src/lib/tries.ts).
export default async function parcelOutgrown({
  event: { data },
  container,
}: SubscriberArgs<{ id?: string; order_id?: string }>) {
  const orderId = data.order_id ?? data.id
  if (orderId) await tellOfOutgrownParcel(container, orderId)
}

export const config: SubscriberConfig = {
  event: [OrderEditWorkflowEvents.CONFIRMED, OrderWorkflowEvents.UPDATED],
}
