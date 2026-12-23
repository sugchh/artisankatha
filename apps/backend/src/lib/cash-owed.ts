import { CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"

import {
  payingPayments,
  type OrderOfPayment,
  type OrderPayment,
  type PaymentCollections,
} from "./order-view"

/** An order's status, payments and transactions, as the read of its cash needs them. */
export type CashOrder<Payment> = PaymentCollections<Payment> &
  OrderOfPayment &
  Readonly<{
    status?: string | null
    transactions?: readonly (Readonly<{ reference?: string | null }> | null)[] | null
  }>

/** A payment as the read of an order's cash needs it. */
export type CashPayment = Readonly<{
  id: string
  provider_id?: string | null
  captured_at?: unknown
  canceled_at?: unknown
}> &
  OrderPayment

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
 *
 * An edit before the parcel cancels the payment too, and nobody was ever asked for that one: Create
 * shipment opened another for what the courier collects (ADR 0171). So a cancelled payment stands here
 * only while no other cash payment took its place.
 */
export function cashNotRecorded<Payment extends CashPayment>(order: CashOrder<Payment>): Payment[] {
  if (order.status === "canceled") return []
  const recorded = recordsCapture(order)
  const cash = payingPayments(order).filter(({ provider_id }) => provider_id === CASH_ON_DELIVERY)
  const replaced = cash.some(({ canceled_at }) => !canceled_at)
  return cash.filter(
    ({ captured_at, canceled_at }) =>
      !(recorded && (captured_at || canceled_at)) && !(replaced && canceled_at && !captured_at)
  )
}

/**
 * The captured payments online that paid for the order and that it doesn't record. A backend that died
 * between the two leaves one. So does Razorpay's `order.paid` when it runs on an order whose backend
 * died before its payment: Medusa then adds the captured payment, and no transaction (2.23.1). A
 * payment captured in part has no time of capture, so it isn't one. A cancelled order has none:
 * cancelling refunds what was paid. A payment that Razorpay's event adds after the cancellation wasn't
 * refunded, and is the operator's to give back (ADR 0168).
 *
 * One that Medusa cancelled after its capture stands here too, as when Admin's Check status fails at
 * the transaction and Razorpay has the money all the same. No try records it, and the operator hears
 * so.
 */
export function onlineNotRecorded<Payment extends CashPayment>(
  order: CashOrder<Payment>
): Payment[] {
  if (order.status === "canceled" || recordsCapture(order)) return []
  return payingPayments(order).filter(
    ({ provider_id, captured_at }) => provider_id === RAZORPAY && Boolean(captured_at)
  )
}
