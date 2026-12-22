import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

import { COD_PROVIDER_ID } from "../modules/cod"
import { reportFollowUp } from "./report"
import type { Run } from "./tries"

type CodPayment = Readonly<{
  id: string
  provider_id: string
  captured_at?: unknown
  canceled_at?: unknown
}>

/** The order a fulfilment belongs to, with its payments and transactions, as Query reads the link. */
type FulfilmentLink = Readonly<{
  order_id: string
  order?: {
    payment_collections?: ({ payments?: (CodPayment | null)[] | null } | null)[] | null
    transactions?: ({ reference?: string | null } | null)[] | null
  } | null
}>

// The courier collected the cash (ADR 0141): a delivered fulfilment captures its order's
// cash-on-delivery payment through Medusa's own capture workflow, which records the order's
// transaction and emits `payment.captured`. A payment already recorded or cancelled, or of another
// provider, is left alone, so a second delivery of the same order, a prepaid order and an event
// delivered twice capture nothing. One run at a time works on an order, under a lock: nothing in
// Medusa stops two that finish the same half-made capture from recording the cash twice.
//
// A capture that fails throws, and is reported once no try is left, since the courier holds the cash
// and the order would read unpaid until someone looks (the old store's Issue 366).

/** Records the cash of a delivered fulfilment's order as paid. */
export async function captureDeliveredCash(
  container: MedusaContainer,
  fulfilmentId: string,
  run?: Run
): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  let orderId: string | undefined
  try {
    const link = await readFulfilmentLink(container, fulfilmentId)
    orderId = link?.order_id
    if (owedInCash(link).length === 0) return
    await container.resolve(Modules.LOCKING).execute(`cod-capture:${orderId}`, async () => {
      // Read again: a run that held the lock may have recorded it.
      for (const { id } of owedInCash(await readFulfilmentLink(container, fulfilmentId))) {
        await capturePaymentWorkflow(container).run({ input: { payment_id: id } })
        logger.info(`cod captured on delivery order_id=${orderId} payment_id=${id}`)
      }
    })
  } catch (error) {
    const ids = { order_id: orderId, fulfillment_id: fulfilmentId }
    reportFollowUp(logger, "cod_capture_failed", ids, error, run)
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
      "order.transactions.reference",
    ],
    filters: { fulfillment_id: fulfilmentId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data[0] as unknown as FulfilmentLink | undefined
}

/**
 * The order's cash payments that it doesn't record as paid. Medusa captures the payment first and
 * writes the order's transaction after, so a run that stopped in between leaves one captured with
 * no transaction: the capture workflow then adds the transaction alone.
 */
function owedInCash(link: FulfilmentLink | undefined): CodPayment[] {
  const recorded = link?.order?.transactions?.some((one) => one?.reference === "capture")
  return (link?.order?.payment_collections ?? [])
    .flatMap((collection) => collection?.payments ?? [])
    .flatMap((payment) =>
      payment?.provider_id === COD_PROVIDER_ID &&
      !payment.canceled_at &&
      !(payment.captured_at && recorded)
        ? [payment]
        : []
    )
}
