import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { settlePaidOrder } from "../lib/settle-paid-order"
import { isLastTry } from "../lib/tries"
import { CHECKOUT_EVENTS } from "../modules/checkout/attempt"

// Razorpay says that a Razorpay order was paid (ADR 0190). Its attempt is settled then and there,
// whether it can still make an order or has ended. One that fails throws, so Medusa's event bus tries
// it again (src/lib/tries.ts).
export default async function razorpayPaid({
  event,
  container,
}: SubscriberArgs<{ razorpay_order_id: string }>) {
  await settlePaidOrder(container, event.data.razorpay_order_id, { lastTry: isLastTry(event) })
}

export const config: SubscriberConfig = { event: CHECKOUT_EVENTS.razorpay_paid }
