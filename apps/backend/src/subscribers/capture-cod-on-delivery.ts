import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { FulfillmentWorkflowEvents } from "@medusajs/framework/utils"

import { captureDeliveredCash } from "../lib/cod-capture"
import { isLastTry } from "../lib/tries"

// The courier collected the cash (ADR 0141). `delivery.created` comes from Medusa's Mark as
// delivered, which the operator's Admin action and the courier's confirmed Delivered scan both
// run (ADR 0143), and it carries the fulfilment's id. A capture that fails throws, so Medusa's event
// bus tries it again (src/lib/tries.ts).
export default async function captureCodOnDelivery({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  await captureDeliveredCash(container, event.data.id, { lastTry: isLastTry(event) })
}

export const config: SubscriberConfig = {
  event: FulfillmentWorkflowEvents.DELIVERY_CREATED,
}
