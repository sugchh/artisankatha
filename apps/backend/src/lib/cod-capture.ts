import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import {
  awaitsItsCash,
  cashNotRecorded,
  type CashOrder,
  type CashParcels,
  type CashPayment,
} from "./cash-owed"
import { workUnderLock, type LockedRun } from "./locks"
import { PAID_FOR_ORDER_FIELDS } from "./order-view"
import { reportFollowUp } from "./report"

/** The order a fulfilment belongs to, with its payments and transactions, as Query reads the link. */
type FulfilmentLink = Readonly<{
  order_id: string
  order?: (CashOrder<CashPayment> & CashParcels) | null
}>

// The courier collected the cash (ADR 0141): a delivered fulfilment captures its order's
// cash-on-delivery payment through Medusa's own capture workflow, which records the order's
// transaction and emits `payment.captured`. A payment already recorded, or of another provider, is
// left alone, so a second delivery of the same order, a prepaid order and an event delivered twice
// capture nothing. Nor does a parcel that the courier brought back to the warehouse, whoever says that
// it was delivered: nobody paid for it (ADR 0171, `awaitsItsCash`). One run at a time works on an
// order, under a lock: nothing in Medusa stops two that finish the same half-made capture from
// recording the cash twice. Admin's own buttons take the same lock (admin-payments.ts).
//
// A capture that fails throws, and is reported once no try is left, since the courier holds the cash
// and the order would read unpaid until someone looks (the old store's Issue 366). So does one of a
// payment that a return cancelled, which Medusa always refuses: the operator marks the rest as paid.
// One that another run has in hand throws too, and is no failure. The follow-up job comes back to
// both (ADR 0168).

/** How long a run waits for another's capture of the same order, and how long a dead one's lasts. */
const CAPTURE_LOCK = { timeout: 5, expire: 60 } as const

/** Records a payment on its order while no other run of the store's does. */
export function underCaptureLock<Answer>(
  container: MedusaContainer,
  orderId: string,
  run: LockedRun | undefined,
  job: () => Promise<Answer>
): Promise<Answer> {
  const lock = { key: `cod-capture:${orderId}`, ...CAPTURE_LOCK }
  return workUnderLock(container, lock, { name: "capture", ids: { order_id: orderId } }, run, job)
}

/** Records the cash of a delivered fulfilment's order as paid. */
export async function captureDeliveredCash(
  container: MedusaContainer,
  fulfilmentId: string,
  run?: LockedRun
): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  let orderId: string | undefined
  try {
    const link = await readFulfilmentLink(container, fulfilmentId)
    orderId = link?.order_id
    if (!orderId || cashNotRecorded(link?.order ?? {}).length === 0) return
    await underCaptureLock(container, orderId, run, async () => {
      // Read again: a run that held the lock may have recorded it.
      const [again, shipments] = await Promise.all([
        readFulfilmentLink(container, fulfilmentId),
        container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id: orderId! }),
      ])
      if (!again?.order || awaitsItsCash(again.order, shipments)) return
      for (const { id } of cashNotRecorded(again.order)) {
        await recordCapture(container, id)
        logger.info(`cod captured on delivery order_id=${orderId} payment_id=${id}`)
      }
    })
  } catch (error) {
    const ids = { order_id: orderId, fulfillment_id: fulfilmentId }
    reportFollowUp(logger, "cod_capture_failed", ids, error, run)
    throw error
  }
}

/**
 * Captures a payment and records it on its order, by Medusa's own workflow, or records alone one that is
 * captured already. Its caller holds the order's lock.
 *
 * Medusa writes the capture, then the payment, and deletes the capture when the second write fails. When
 * only the answer to it was lost, the payment stays captured with no capture. The order's transaction is
 * written from the capture, so every later try then wrote nothing and said nothing. So the capture is
 * put back first, for the whole of the payment, as the store captures every payment.
 */
export async function recordCapture(container: MedusaContainer, payment_id: string): Promise<void> {
  const payments = container.resolve(Modules.PAYMENT)
  const { captured_at, captures, amount } = await payments.retrievePayment(payment_id, {
    relations: ["captures"],
  })
  if (captured_at && (captures ?? []).length === 0) {
    // Medusa's type leaves out what it has for each of its records.
    const { createCaptures } = payments as unknown as {
      createCaptures: (row: { payment: string; amount: unknown }) => Promise<unknown>
    }
    await createCaptures.call(payments, { payment: payment_id, amount })
  }
  await capturePaymentWorkflow(container).run({ input: { payment_id } })
}

async function readFulfilmentLink(
  container: MedusaContainer,
  fulfilmentId: string
): Promise<FulfilmentLink | undefined> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order_fulfillment",
    fields: [
      "order_id",
      "order.status",
      ...PAID_FOR_ORDER_FIELDS.map((field) => `order.${field}` as const),
      "order.payment_collections.payments.id",
      "order.payment_collections.payments.provider_id",
      "order.payment_collections.payments.captured_at",
      "order.payment_collections.payments.canceled_at",
      "order.transactions.reference",
      "order.fulfillments.id",
      "order.fulfillments.canceled_at",
      "order.fulfillments.delivered_at",
      "order.fulfillments.data",
    ],
    filters: { fulfillment_id: fulfilmentId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data[0] as unknown as FulfilmentLink | undefined
}
