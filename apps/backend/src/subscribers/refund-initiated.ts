import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { PaymentEvents } from "@medusajs/framework/utils"

import { notifyRefunds } from "../lib/order-notifications"
import { isLastTry } from "../lib/tries"

// The refund email of an order (ADR 0144), on Admin's Refund's `payment.refunded`. An email that
// fails throws, so Medusa's event bus tries it again (src/lib/tries.ts).
export default async function refundInitiated({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  await notifyRefunds(container, event.data.id, { lastTry: isLastTry(event) })
}

export const config: SubscriberConfig = { event: PaymentEvents.REFUNDED }
