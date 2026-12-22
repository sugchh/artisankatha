import { CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"

import {
  paidForOrder,
  paymentRows,
  type PaymentCollections,
  type RefundedPayment,
} from "./order-view"

/** An order's status, payments and transactions, as the read of its cash needs them. */
export type CashOrder<Payment> = PaymentCollections<Payment> &
  Readonly<{
    status?: string | null
    created_at?: Date | string
    transactions?: readonly (Readonly<{ reference?: string | null }> | null)[] | null
  }>

/** A payment as the read of an order's cash needs it. */
export type CashPayment = Readonly<{
  id: string
  provider_id?: string | null
  captured_at?: unknown
  canceled_at?: unknown
}> &
  RefundedPayment

/** Whether an order's transactions say that a payment of it was captured. */
export const recordsCapture = ({ transactions }: Pick<CashOrder<unknown>, "transactions">) =>
  (transactions ?? []).some((one) => one?.reference === "capture")

/**
 * The order's cash payments that it doesn't record as paid. Medusa captures the payment first and
 * writes the order's transaction after, so a run that stopped in between leaves one captured with
 * no transaction: the capture workflow then adds the transaction alone.
 *
 * A return of some pieces cancels a payment that wasn't captured, and Medusa asks for the rest in a
 * new one. The courier has the cash of a parcel that was delivered all the same, so the payment
 * stands here until the order records that it was paid. No capture of it succeeds, and the operator
 * hears so. Only a delivery asks for an order's cash, so a parcel that came back to the warehouse,
 * whose payment is cancelled the same way, is never asked about.
 */
export function cashNotRecorded<Payment extends CashPayment>(order: CashOrder<Payment>): Payment[] {
  if (order.status === "canceled") return []
  const recorded = recordsCapture(order)
  return paymentRows(order).filter(
    ({ provider_id, captured_at, canceled_at }) =>
      provider_id === CASH_ON_DELIVERY && !(recorded && (captured_at || canceled_at))
  )
}

/**
 * The order's payments online that were captured and that it doesn't record. A backend that died
 * between the two leaves one. So does Razorpay's `order.paid` when it runs on an order whose backend
 * died before its payment: Medusa then adds the captured payment, and no transaction (2.23.1). A
 * payment captured in part has no time of capture, so it isn't one. A cancelled order has none:
 * cancelling refunds what was paid. A payment that Razorpay's event adds after the cancellation wasn't
 * refunded, and is the operator's to give back (ADR 0168).
 *
 * One that Medusa cancelled after its capture stands here too, as when Admin's Check status fails at
 * the transaction and Razorpay has the money all the same. No try records it, and the operator hears
 * so. One that was refunded before the order was made never paid for it, and has nothing to record.
 */
export function onlineNotRecorded<Payment extends CashPayment>(
  order: CashOrder<Payment>
): Payment[] {
  if (order.status === "canceled" || recordsCapture(order)) return []
  return paymentRows(order).filter(
    (payment) =>
      payment.provider_id === RAZORPAY &&
      Boolean(payment.captured_at) &&
      paidForOrder(payment, order.created_at)
  )
}
