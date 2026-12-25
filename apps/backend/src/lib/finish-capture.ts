import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

import { onlineNotRecorded, recordsCapture, type CashOrder, type CashPayment } from "./cash-owed"
import { underCaptureLock } from "./cod-capture"
import type { LockedRun } from "./locks"
import { paidForOrder, paymentRows } from "./order-view"
import { reportFollowUp } from "./report"

// A payment that reads captured on an order that doesn't record it (ADR 0168). Medusa writes the
// order's transaction after the capture, so a backend that dies in between leaves an order that Admin
// shows as Captured beside its whole amount outstanding. A return of it is then reckoned wrongly.
//
// Both ways here run Medusa's own capture workflow, under the lock the cash is recorded under, on the
// order as it reads once they hold that lock. On a payment that reads captured the workflow captures
// nothing and asks Razorpay for nothing (Medusa 2.23.1): it adds the order's transaction alone.

/**
 * The operator's way (scripts/finish-capture.ts), for any order: records its captured payments and
 * answers their ids. Refuses an order with no such payment, or whose payment is recorded already.
 */
export function runFinishCapture(container: MedusaContainer, orderId: string): Promise<string[]> {
  return recordCaptured(container, orderId, undefined, (order) => {
    const captured = paymentRows(order).filter(
      (payment) => payment.captured_at && paidForOrder(payment, order.created_at)
    )
    if (captured.length === 0) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order ${orderId} has no payment that reads Captured, so there is nothing to finish`
      )
    }
    if (recordsCapture(order)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order ${orderId} records its payment already`
      )
    }
    return captured
  })
}

/**
 * The follow-up job's way: records the payments online that the order lacks, by the rule the job goes
 * by, or nothing when the order was recorded or cancelled since the job read it. Reports a failure.
 */
export async function recordOnlinePayment(
  container: MedusaContainer,
  orderId: string,
  run?: LockedRun
): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const recorded = await recordCaptured(container, orderId, run, onlineNotRecorded)
    for (const id of recorded) {
      logger.info(`online payment recorded order_id=${orderId} payment_id=${id}`)
    }
  } catch (error) {
    reportFollowUp(logger, "capture_not_recorded", { order_id: orderId }, error, run)
    throw error
  }
}

/**
 * Records on an order, under its lock, those of its payments that `missing` names. Their ids. One
 * that can't be recorded never holds back the next, as when Medusa cancelled the first payment, its
 * refund failed, and the shopper paid again: the rest are recorded, and then the first failure is
 * thrown.
 */
function recordCaptured(
  container: MedusaContainer,
  orderId: string,
  run: LockedRun | undefined,
  missing: (order: CashOrder<CashPayment>) => readonly CashPayment[]
): Promise<string[]> {
  return underCaptureLock(container, orderId, run, async () => {
    const payments = missing(await readOrder(container, orderId)).map(({ id }) => id)
    const failures: unknown[] = []
    for (const payment_id of payments) {
      await capturePaymentWorkflow(container)
        .run({ input: { payment_id } })
        .catch((error: unknown) => failures.push(error))
    }
    if (failures.length > 0) throw failures[0]
    return payments
  })
}

async function readOrder(
  container: MedusaContainer,
  orderId: string
): Promise<CashOrder<CashPayment>> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      "id",
      "status",
      "created_at",
      "payment_collections.payments.id",
      "payment_collections.payments.provider_id",
      "payment_collections.payments.captured_at",
      "payment_collections.payments.refunds.status",
      "payment_collections.payments.refunds.created_at",
      "transactions.reference",
    ],
    filters: { id: orderId, is_draft_order: false },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as CashOrder<CashPayment> | undefined
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `No order ${orderId}`)
  return order
}
