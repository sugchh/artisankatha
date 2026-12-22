import { CASH_ON_DELIVERY } from "@artisankatha/shared"

import { paymentRows, type PaymentCollections } from "./order-view"

/** An order's status, payments and transactions, as the read of its cash needs them. */
export type CashOrder<Payment> = PaymentCollections<Payment> &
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
}>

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
  const recorded = (order.transactions ?? []).some((one) => one?.reference === "capture")
  return paymentRows(order).filter(
    ({ provider_id, captured_at, canceled_at }) =>
      provider_id === CASH_ON_DELIVERY && !(recorded && (captured_at || canceled_at))
  )
}
