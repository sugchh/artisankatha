import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, FulfillmentWorkflowEvents } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

import { COD_PROVIDER_ID } from "../modules/cod"

type CodPayment = Readonly<{
  id: string
  provider_id: string
  captured_at?: unknown
  canceled_at?: unknown
}>

/** The order a fulfilment belongs to, with its payments, as Query reads the link. */
type FulfilmentLink = Readonly<{
  order_id: string
  order?: {
    payment_collections?: ({ payments?: (CodPayment | null)[] | null } | null)[] | null
  } | null
}>

// The courier collected the cash (ADR 0141): a delivered fulfilment captures its order's
// cash-on-delivery payment through Medusa's own capture workflow, which records the order's
// transaction and emits `payment.captured`. `delivery.created` comes from Medusa's Mark as
// delivered, which the operator's Admin action and the courier's confirmed Delivered scan both
// run (ADR 0143), and it carries the fulfilment's id. A payment already captured or cancelled,
// or of another provider, is left alone, so a second delivery of the same order, a prepaid order
// and an event delivered twice capture nothing. A capture that fails throws, and Medusa's event
// bus logs it.
export default async function captureCodOnDelivery({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: "order_fulfillment",
    fields: [
      "order_id",
      "order.payment_collections.payments.id",
      "order.payment_collections.payments.provider_id",
      "order.payment_collections.payments.captured_at",
      "order.payment_collections.payments.canceled_at",
    ],
    filters: { fulfillment_id: data.id },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const link = links[0] as unknown as FulfilmentLink | undefined
  if (!link) return

  const owed = (link.order?.payment_collections ?? [])
    .flatMap((collection) => collection?.payments ?? [])
    .flatMap((payment) =>
      payment?.provider_id === COD_PROVIDER_ID && !payment.captured_at && !payment.canceled_at
        ? [payment]
        : []
    )
  for (const payment of owed) {
    await capturePaymentWorkflow(container).run({ input: { payment_id: payment.id } })
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .info(`cod captured on delivery order_id=${link.order_id} payment_id=${payment.id}`)
  }
}

export const config: SubscriberConfig = {
  event: FulfillmentWorkflowEvents.DELIVERY_CREATED,
}
