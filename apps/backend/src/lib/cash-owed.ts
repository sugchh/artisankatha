import { CASH_ON_DELIVERY } from "@artisankatha/shared"

import { paymentRows } from "./order-view"

/** An order's payments and transactions, as the read of its cash needs them. */
export type CashOrder<Payment> = Readonly<{
  payment_collections?: readonly ({ payments?: readonly (Payment | null)[] | null } | null)[] | null
  transactions?: readonly (Readonly<{ reference?: string | null }> | null)[] | null
}>

type CashPayment = Readonly<{
  id: string
  provider_id?: string | null
  captured_at?: unknown
  canceled_at?: unknown
}>

/**
 * The order's cash payments that it doesn't record as paid. Medusa captures the payment first and
 * writes the order's transaction after, so a run that stopped in between leaves one captured with
 * no transaction: the capture workflow then adds the transaction alone.
 */
export function cashNotRecorded<Payment extends CashPayment>(order: CashOrder<Payment>): Payment[] {
  const recorded = (order.transactions ?? []).some((one) => one?.reference === "capture")
  return paymentRows(order).filter(
    ({ provider_id, captured_at, canceled_at }) =>
      provider_id === CASH_ON_DELIVERY && !canceled_at && !(captured_at && recorded)
  )
}
