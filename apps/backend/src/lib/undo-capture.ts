import { CASH_ON_DELIVERY } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import type { ShipmentRow } from "../modules/logistics/service"
import { fulfilmentFacts, fulfilmentsOf } from "../modules/logistics/shipping"
import { courierStatusFamily } from "../modules/logistics/tracking"
import { waitingScans } from "../modules/logistics/waiting-scans"
import { shiprocketClient } from "../modules/shiprocket/client"
import { awaitsItsCash, type CashOrder, type CashParcels, type CashPayment } from "./cash-owed"
import { underCaptureLock } from "./cod-capture"
import { causeOf } from "./errors"
import { PAID_FOR_ORDER_FIELDS, payingPayments } from "./order-view"
import { underParcelLock } from "./parcel-marks"
import { correctEveryTaxDocument } from "./tax-corrections"

// What an order records as paid and nobody paid (ADR 0171), taken back by the operator's script
// (scripts/undo-capture.ts). It moves no money, and it is one of two things:
//
// - One payment written down twice, by two that recorded it in the same second, before Admin's buttons
//   took the store's lock. The lines beside the first go.
// - The cash of a parcel that was never delivered: the courier said delivered, and then brought it back
//   to the warehouse, or somebody pressed Capture payment before the parcel, when Admin still let
//   them. Or a hand pressed Mark as delivered, and the courier hasn't: no scan of its says so, nor
//   Shiprocket's tracking, which is asked now, since a scan can be lost. The payment is then open again,
//   as before, and the order has no parcel delivered, so its cash is recorded once it does arrive.
//
// A return that was received while the order read as paid asked for no credit note, since a paid order's
// waits for its refund. So what the tax documents lack once nobody has paid is issued at the end (ADR
// 0144), however long ago the parcel came back.
//
// Everything else runs under the parcel's locks, since a scan writes the order's lines too, and the lock
// that a capture is recorded under. Each write leaves the order in a state that this reads the same way,
// so a run that stopped halfway is finished by the next.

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
type ParcelRow = NonNullable<NonNullable<CashParcels["fulfillments"]>[number]> &
  Readonly<{
    items?: readonly (Readonly<{ line_item_id?: string | null; quantity: unknown }> | null)[] | null
  }>
type OrderRow = Omit<CashOrder<PaymentRow>, "transactions"> &
  Readonly<{
    version: number
    transactions?: readonly (TransactionRow | null)[] | null
    fulfillments?: readonly (ParcelRow | null)[] | null
  }>

/** Medusa's services with the writes that its types leave out. */
type Orders = {
  listOrderItems: (
    filters: Readonly<{ order_id: string; version: number }>
  ) => Promise<{ id: string; item_id: string }[]>
  updateOrderItems: (rows: { id: string; delivered_quantity: number }[]) => Promise<unknown>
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
export async function runUndoCapture(container: MedusaContainer, orderId: string): Promise<string> {
  const done = await underParcelLock(container, orderId, undefined, () =>
    takeBack(container, orderId)
  )
  try {
    await correctEveryTaxDocument(container, orderId)
    return done
  } catch (cause) {
    return `${done}. Its tax documents couldn't be put right (${causeOf(cause)}): run tax-corrections for this order`
  }
}

function takeBack(container: MedusaContainer, orderId: string): Promise<string> {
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
  const byHand = await markedByHand(order, shipments)
  const isStillOut = (parcel: ParcelRow | null) =>
    parcel && byHand.includes(parcel.id) ? { ...parcel, delivered_at: null } : parcel
  const known = { ...order, fulfillments: order.fulfillments?.map(isStillOut) }
  if (!awaitsItsCash(known, shipments)) {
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
  await takeBackDelivery(container, orderId, order, byHand)
  for (const id of [...cameBack.map((parcel) => parcel.id), ...byHand]) {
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
  return byHand.length > 0
    ? "took back the cash it recorded as paid: Admin's Mark as delivered had said that the parcel arrived, and the courier hasn't"
    : "took back the cash it recorded as paid: nothing was collected for it"
}

/**
 * The parcels that read as delivered by a hand alone: no scan that the store took or keeps says so, and
 * neither does Shiprocket's tracking now. One that Shiprocket didn't book has no courier to ask, so the
 * hand's word stands.
 */
async function markedByHand(
  { fulfillments }: OrderRow,
  shipments: readonly ShipmentRow[]
): Promise<string[]> {
  const isDelivered = (label: string | null) =>
    label !== null && courierStatusFamily(label) === "delivered"
  const byHand: string[] = []
  for (const parcel of fulfillments ?? []) {
    if (!parcel?.delivered_at || parcel.canceled_at) continue
    const row = shipments.find((one) => fulfilmentsOf(one, [fulfilmentFacts(parcel)]).length > 0)
    if (!row?.awb || row.stage === "rto" || isDelivered(row.last_status_label)) continue
    if (waitingScans(row.scans_waiting).some(({ label }) => isDelivered(label))) continue
    if (isDelivered(await shiprocketClient().trackingStatus(row.awb))) continue
    byHand.push(parcel.id)
  }
  return byHand
}

/**
 * Has the order's lines say again that these parcels' pieces are on their way, as they do once the others
 * are counted alone. Medusa has no way back from a delivery, and refuses the real one for a piece that
 * reads as delivered. The lines go before the parcels, so that a run that stopped between the two finds
 * the same parcels again.
 */
async function takeBackDelivery(
  container: MedusaContainer,
  orderId: string,
  { version, fulfillments }: OrderRow,
  byHand: readonly string[]
): Promise<void> {
  if (byHand.length === 0) return
  const orders = container.resolve(Modules.ORDER) as unknown as Orders
  const parcels = (fulfillments ?? []).flatMap((one) => (one ? [one] : []))
  const piecesOf = (some: readonly ParcelRow[], line: string) =>
    some
      .flatMap(({ items }) => items ?? [])
      .reduce((sum, one) => sum + (one?.line_item_id === line ? Number(one.quantity) : 0), 0)
  const arrived = parcels.filter(
    ({ id, delivered_at, canceled_at }) => delivered_at && !canceled_at && !byHand.includes(id)
  )
  const marked = parcels.filter(({ id }) => byHand.includes(id))
  const lines = await orders.listOrderItems({ order_id: orderId, version })
  await orders.updateOrderItems(
    lines
      .filter(({ item_id }) => piecesOf(marked, item_id) > 0)
      .map(({ id, item_id }) => ({ id, delivered_quantity: piecesOf(arrived, item_id) }))
  )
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
      "fulfillments.items.line_item_id",
      "fulfillments.items.quantity",
    ],
    filters: { id: orderId, is_draft_order: false },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as OrderRow | undefined
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `No order ${orderId}`)
  return order
}
