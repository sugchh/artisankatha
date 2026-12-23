import { CASH_ON_DELIVERY } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import { fulfilmentFacts, fulfilmentsOf } from "../modules/logistics/shipping"
import { awaitsItsCash, type CashOrder, type CashParcels, type CashPayment } from "./cash-owed"
import { underCaptureLock } from "./cod-capture"
import { PAID_FOR_ORDER_FIELDS, payingPayments } from "./order-view"

// What an order records as paid and nobody paid (ADR 0171), taken back by the operator's script
// (scripts/undo-capture.ts). It moves no money, and it is one of two things:
//
// - One payment written down twice, by two that recorded it in the same second, before Admin's buttons
//   took the store's lock. The lines beside the first go.
// - The cash of a parcel that was never delivered: the courier said delivered, and then brought it back
//   to the warehouse, or somebody pressed Capture payment before the parcel, when Admin still let
//   them. The payment is then open again, as before, and the order has no parcel delivered.
//
// Everything runs under the lock that a capture is recorded under. Each write leaves the order in a
// state that this reads the same way, so a run that stopped halfway is finished by the next.

type TransactionRow = Readonly<{
  id: string
  reference?: string | null
  reference_id?: string | null
  created_at: Date | string
}>
type PaymentRow = CashPayment &
  Readonly<{
    payment_collection_id: string
    captures?: readonly (Readonly<{ id: string }> | null)[] | null
  }>
type OrderRow = Omit<CashOrder<PaymentRow>, "transactions"> &
  CashParcels &
  Readonly<{ version: number; transactions?: readonly (TransactionRow | null)[] | null }>

/** Medusa's services with the writes that its types leave out. */
type Orders = {
  updateOrderTransactions: (rows: { id: string; version: number }[]) => Promise<unknown>
  softDeleteOrderTransactions: (ids: string[]) => Promise<unknown>
}
type Payments = {
  softDeleteCaptures: (ids: string[]) => Promise<unknown>
  updatePayment: (row: { id: string; captured_at: null }) => Promise<unknown>
  updatePaymentCollections: (
    id: string,
    changes: { status: "authorized"; captured_amount: 0; completed_at: null }
  ) => Promise<unknown>
}

/** Takes back what the order records and nobody paid, and answers what it took back, in words. */
export function runUndoCapture(container: MedusaContainer, orderId: string): Promise<string> {
  return underCaptureLock(container, orderId, undefined, async () => {
    const order = await readOrder(container, orderId)
    const repeated = repeatedCaptures(order)
    if (repeated.length > 0) {
      await removeTransactions(container, order, repeated)
      return `took back ${repeated.length} of its payment's transactions, which was written down more than once`
    }
    return undoUncollected(container, orderId, order)
  })
}

async function undoUncollected(
  container: MedusaContainer,
  orderId: string,
  order: OrderRow
): Promise<string> {
  const refused = (why: string) =>
    new MedusaError(MedusaError.Types.NOT_ALLOWED, `Order ${orderId} ${why}`)
  const shipments = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .listShipments({ order_id: orderId })
  const cash = payingPayments(order).filter(
    ({ provider_id, captured_at, captures }) =>
      provider_id === CASH_ON_DELIVERY && (captured_at || (captures ?? []).length > 0)
  )
  if (cash.length === 0) throw refused("records no cash as paid, and no payment twice")
  if (!awaitsItsCash(order, shipments)) {
    throw refused("has a parcel that was delivered, so its cash was collected")
  }
  if (cash.some(({ refunds }) => (refunds ?? []).length > 0)) {
    throw refused("has a refund of that cash, which stays on record")
  }

  // The parcels first: with none delivered, no job records the cash again while this runs.
  const parcels = (order.fulfillments ?? []).flatMap((one) => (one ? [fulfilmentFacts(one)] : []))
  const cameBack = shipments
    .filter(({ stage }) => stage === "rto")
    .flatMap((row) => fulfilmentsOf(row, parcels))
  for (const { id } of cameBack) {
    await container.resolve(Modules.FULFILLMENT).updateFulfillment(id, { delivered_at: null })
  }
  const captures = cash.flatMap((one) =>
    (one.captures ?? []).flatMap((row) => (row ? [row.id] : []))
  )
  const recorded = (order.transactions ?? []).flatMap((one) =>
    one?.reference === "capture" && captures.includes(one.reference_id ?? "") ? [one.id] : []
  )
  await removeTransactions(container, order, recorded)
  const payments = container.resolve(Modules.PAYMENT) as unknown as Payments
  if (captures.length > 0) await payments.softDeleteCaptures(captures)
  for (const { id, payment_collection_id } of cash) {
    await payments.updatePaymentCollections(payment_collection_id, {
      status: "authorized",
      captured_amount: 0,
      completed_at: null,
    })
    await payments.updatePayment({ id, captured_at: null })
  }
  return "took back the cash it recorded as paid: nothing was collected for it"
}

/** The transactions of one capture, but for the oldest of each. */
function repeatedCaptures(order: OrderRow): string[] {
  const seen = new Set<string>()
  const at = ({ created_at }: TransactionRow) => new Date(created_at).getTime()
  return (order.transactions ?? [])
    .flatMap((one) => (one?.reference === "capture" && one.reference_id ? [one] : []))
    .sort((a, b) => at(a) - at(b))
    .flatMap(({ id, reference_id }) => {
      if (seen.has(reference_id!)) return [id]
      seen.add(reference_id!)
      return []
    })
}

/**
 * Removes transactions of an order, and their amounts from its summary. Medusa keeps a summary for each
 * version of an order and takes the amount off that of the transaction's own, which the order may have
 * left behind, so each is moved to the order's version first.
 */
async function removeTransactions(
  container: MedusaContainer,
  { version }: OrderRow,
  ids: readonly string[]
): Promise<void> {
  if (ids.length === 0) return
  const orders = container.resolve(Modules.ORDER) as unknown as Orders
  await orders.updateOrderTransactions(ids.map((id) => ({ id, version })))
  await orders.softDeleteOrderTransactions([...ids])
}

async function readOrder(container: MedusaContainer, orderId: string): Promise<OrderRow> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      "id",
      "version",
      "status",
      ...PAID_FOR_ORDER_FIELDS,
      "payment_collections.payments.id",
      "payment_collections.payments.provider_id",
      "payment_collections.payments.payment_collection_id",
      "payment_collections.payments.captured_at",
      "payment_collections.payments.captures.id",
      "transactions.id",
      "transactions.reference",
      "transactions.reference_id",
      "transactions.created_at",
      "fulfillments.id",
      "fulfillments.canceled_at",
      "fulfillments.delivered_at",
      "fulfillments.data",
    ],
    filters: { id: orderId, is_draft_order: false },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as OrderRow | undefined
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `No order ${orderId}`)
  return order
}
