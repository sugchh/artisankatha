import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { OrderWorkflowEvents, PaymentEvents } from "@medusajs/framework/utils"

import { correctTaxDocuments, orderOfPayment } from "../lib/tax-corrections"

/** What each event carries, as Medusa 2.23.1's workflows emit it. */
type CorrectionEvents = Readonly<{
  [OrderWorkflowEvents.CANCELED]: Readonly<{ id: string }>
  [OrderWorkflowEvents.RETURN_RECEIVED]: Readonly<{ order_id: string; return_id: string }>
  [PaymentEvents.REFUNDED]: Readonly<{ id: string }>
}>

// The order's GST corrections (ADR 0144). Medusa's `order.canceled` carries the order's id,
// `payment.refunded` the payment's (Admin's Refund emits it; the cancel's own refund of a captured
// payment doesn't), and `order.return_received` the order's and the return's. Each runs the one
// rule against the order as it stands. Failures: src/lib/tax-corrections.ts.
export default async function invoiceCreditNote({
  event: { name, data },
  container,
}: SubscriberArgs<CorrectionEvents[keyof CorrectionEvents]>) {
  if (name === OrderWorkflowEvents.CANCELED) {
    const { id } = data as CorrectionEvents[typeof OrderWorkflowEvents.CANCELED]
    await correctTaxDocuments(container, id, { event: "canceled" })
  } else if (name === OrderWorkflowEvents.RETURN_RECEIVED) {
    const { order_id, return_id } =
      data as CorrectionEvents[typeof OrderWorkflowEvents.RETURN_RECEIVED]
    await correctTaxDocuments(container, order_id, { event: "return_received", return_id })
  } else if (name === PaymentEvents.REFUNDED) {
    const { id } = data as CorrectionEvents[typeof PaymentEvents.REFUNDED]
    const orderId = await orderOfPayment(container, id)
    if (orderId) await correctTaxDocuments(container, orderId, { event: "refunded" })
  }
}

export const config: SubscriberConfig = {
  event: [
    OrderWorkflowEvents.CANCELED,
    OrderWorkflowEvents.RETURN_RECEIVED,
    PaymentEvents.REFUNDED,
  ],
}
