import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, FulfillmentWorkflowEvents } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

import { reportFailure } from "../lib/report"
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
// and an event delivered twice capture nothing. A capture that fails is reported, since the courier
// holds the cash and the order would read unpaid until someone looks (the old store's Issue 366),
// and throws: Medusa's event bus logs it and doesn't try again.
export default async function captureCodOnDelivery({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  let orderId: string | undefined
  try {
    const link = await readFulfilmentLink(container, data.id)
    orderId = link?.order_id
    for (const { id } of owedInCash(link)) {
      await capturePaymentWorkflow(container).run({ input: { payment_id: id } })
      logger.info(`cod captured on delivery order_id=${orderId} payment_id=${id}`)
    }
  } catch (error) {
    const ids = { order_id: orderId, fulfillment_id: data.id }
    reportFailure(logger, "cod_capture_failed", ids, error)
    throw error
  }
}

async function readFulfilmentLink(
  container: MedusaContainer,
  fulfilmentId: string
): Promise<FulfilmentLink | undefined> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order_fulfillment",
    fields: [
      "order_id",
      "order.payment_collections.payments.id",
      "order.payment_collections.payments.provider_id",
      "order.payment_collections.payments.captured_at",
      "order.payment_collections.payments.canceled_at",
    ],
    filters: { fulfillment_id: fulfilmentId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data[0] as unknown as FulfilmentLink | undefined
}

/** The order's cash payments that are neither captured nor cancelled. */
function owedInCash(link: FulfilmentLink | undefined): CodPayment[] {
  return (link?.order?.payment_collections ?? [])
    .flatMap((collection) => collection?.payments ?? [])
    .flatMap((payment) =>
      payment?.provider_id === COD_PROVIDER_ID && !payment.captured_at && !payment.canceled_at
        ? [payment]
        : []
    )
}

export const config: SubscriberConfig = {
  event: FulfillmentWorkflowEvents.DELIVERY_CREATED,
}
