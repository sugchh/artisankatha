import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  OrderChangeStatus,
  OrderChangeType,
  ReturnStatus,
} from "@medusajs/framework/utils"
import { cancelReturnRequestWorkflow } from "@medusajs/medusa/core-flows"

import { RTO_RETURN_REASON } from "../modules/invoicing/corrections"
import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import {
  fulfilmentFacts,
  fulfilmentsOf,
  type ParcelShipmentRow,
} from "../modules/logistics/shipping"
import {
  CAME_BACK,
  openParcelReturnWorkflow,
  type ReturnedPiece,
} from "../workflows/logistics/open-parcel-return"
import { awaitsItsCash, recordsCapture, type CashOrder, type CashPayment } from "./cash-owed"
import { PAID_FOR_ORDER_FIELDS } from "./order-view"
import { openChangeOf } from "./open-changes"
import { markParcel } from "./parcel-marks"
import { findWarehouseId } from "./warehouse"

// A parcel that the courier brought back to the warehouse, taken in again (ADR 0192). Admin's own Create
// return counts the pieces that were delivered, and none of these ever was, so it stays grey. The one
// button left, Mark as delivered, had the store record cash that nobody paid. So Order operations has a
// press of its own while the pieces of such a parcel aren't received: it opens Medusa's own return for
// them, with the reason "Returned to origin", and Medusa's own Receive items does the rest: the pieces
// go back in stock, a damaged one doesn't, and the credit note is a return to origin's (ADR 0144).

type Rows<Row> = readonly (Row | null)[] | null

/** An order as this reads it: its lines with what became of their pieces, and its parcels. */
export type OrderOfParcels = Readonly<{
  status?: string | null
  items?: Rows<
    Readonly<{
      id: string
      detail?: Readonly<{
        fulfilled_quantity?: unknown
        return_requested_quantity?: unknown
        return_received_quantity?: unknown
        return_dismissed_quantity?: unknown
      }> | null
    }>
  >
  fulfillments?: Rows<
    Readonly<{
      id: string
      canceled_at?: string | Date | null
      delivered_at?: string | Date | null
      data?: unknown
      items?: Rows<Readonly<{ line_item_id?: string | null; quantity: unknown }>>
    }>
  >
}>

/** A return of the order, with the reason that each of its lines came back for. */
export type ReturnOfOrder = Readonly<{
  id: string
  status: string
  canceled_at?: string | Date | null
  items?: Rows<
    Readonly<{
      item_id: string
      quantity: unknown
      reason?: Readonly<{ value?: string | null }> | null
    }>
  >
}>

/** What is still to take in of the parcels that came back. */
export type ParcelBack = Readonly<{
  /** The return that waits for them, once a press has opened it, or null. */
  return_id: string | null
  /** By order line: of that return, or for the one that a press opens. */
  pieces: readonly ReturnedPiece[]
}>

const present = <Row>(rows: Rows<Row> | undefined): Row[] =>
  (rows ?? []).flatMap((row) => (row ? [row] : []))

/** How many pieces of each line some rows have. */
function byLine(rows: readonly Readonly<{ id: string; quantity: unknown }>[]): Map<string, number> {
  const pieces = new Map<string, number>()
  for (const { id, quantity } of rows) pieces.set(id, (pieces.get(id) ?? 0) + Number(quantity))
  return pieces
}

/**
 * What an order still has to take in of the parcels that the courier brought back to the warehouse, or
 * null when there is nothing. A parcel that was delivered beside one that came back keeps its pieces out
 * of it, and so do the pieces that a return has already, for whatever reason.
 */
export function parcelBack(
  order: OrderOfParcels,
  shipments: readonly Pick<ParcelShipmentRow, "stage" | "fulfillment_id" | "awb">[],
  returns: readonly ReturnOfOrder[]
): ParcelBack | null {
  if (order.status === "canceled") return null
  const parcels = present(order.fulfillments)
    .filter(({ canceled_at }) => !canceled_at)
    .map((parcel) => ({ ...fulfilmentFacts(parcel), items: parcel.items }))
  const cameBack = shipments
    .filter(({ stage }) => stage === "rto")
    .flatMap((row) => fulfilmentsOf(row, parcels))
  if (cameBack.length === 0) return null

  const lines = new Map(present(order.items).map(({ id, detail }) => [id, detail]))
  /** The lines of a return that came back to origin. */
  const toOrigin = ({ items }: ReturnOfOrder) =>
    present(items)
      .filter(({ reason }) => reason?.value === RTO_RETURN_REASON.value)
      .map(({ item_id, quantity }) => ({ id: item_id, quantity }))
  const standing = returns.filter(
    ({ canceled_at, status }) => !canceled_at && status !== ReturnStatus.OPEN
  )

  for (const one of standing) {
    if (one.status === ReturnStatus.RECEIVED) continue
    const pieces = toOrigin(one).flatMap(({ id, quantity }) => {
      const left = Number(lines.get(id)?.return_requested_quantity ?? 0)
      const waiting = Math.min(Number(quantity), left)
      return waiting > 0 ? [{ id, quantity: waiting }] : []
    })
    if (pieces.length > 0) return { return_id: one.id, pieces }
  }

  const taken = byLine(standing.flatMap(toOrigin))
  const back = byLine(
    cameBack.flatMap(({ items }) =>
      present(items).flatMap(({ line_item_id, quantity }) =>
        line_item_id ? [{ id: line_item_id, quantity }] : []
      )
    )
  )
  const pieces = [...back].flatMap(([id, quantity]) => {
    const { fulfilled_quantity, ...gone } = lines.get(id) ?? {}
    const { return_requested_quantity, return_received_quantity, return_dismissed_quantity } =
      gone as Record<string, unknown>
    const out =
      Number(fulfilled_quantity ?? 0) -
      Number(return_requested_quantity ?? 0) -
      Number(return_received_quantity ?? 0) -
      Number(return_dismissed_quantity ?? 0)
    const left = Math.min(quantity - (taken.get(id) ?? 0), out)
    return left > 0 ? [{ id, quantity: left }] : []
  })
  return pieces.length > 0 ? { return_id: null, pieces } : null
}

/** The fields of an order that `parcelBack` reads, for Query. */
const ORDER_FIELDS = [
  "status",
  "items.id",
  "items.detail.fulfilled_quantity",
  "items.detail.return_requested_quantity",
  "items.detail.return_received_quantity",
  "items.detail.return_dismissed_quantity",
  "fulfillments.id",
  "fulfillments.canceled_at",
  "fulfillments.delivered_at",
  "fulfillments.data",
  "fulfillments.items.line_item_id",
  "fulfillments.items.quantity",
] as const

type ReadOrder = OrderOfParcels & CashOrder<CashPayment> & Readonly<{ display_id: unknown }>

/** An order with its returns, and what is still to take in of it. */
async function readBack(
  container: MedusaContainer,
  orderId: string,
  shipments: readonly ParcelShipmentRow[]
): Promise<Readonly<{ order: ReadOrder; back: ParcelBack | null }>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: orders }, { data: returns }] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        "display_id",
        ...ORDER_FIELDS,
        ...PAID_FOR_ORDER_FIELDS,
        "payment_collections.payments.id",
        "payment_collections.payments.provider_id",
        "transactions.reference",
      ],
      filters: { id: orderId },
    }),
    query.graph({
      entity: "return",
      fields: [
        ...["id", "status", "canceled_at"],
        ...["items.item_id", "items.quantity", "items.reason.value"],
      ],
      filters: { order_id: orderId },
    }),
  ])
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = orders[0] as unknown as ReadOrder | undefined
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${orderId} was not found`)
  return { order, back: parcelBack(order, shipments, returns as unknown as ReturnOfOrder[]) }
}

/** How many pieces an order has still to take in, from its shipments: 0 for almost every order. */
export async function piecesToReceive(
  container: MedusaContainer,
  orderId: string,
  shipments: readonly ParcelShipmentRow[]
): Promise<number> {
  if (!shipments.some(({ stage }) => stage === "rto")) return 0
  const { back } = await readBack(container, orderId, shipments)
  return (back?.pieces ?? []).reduce((sum, { quantity }) => sum + quantity, 0)
}

const refused = (words: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, words)

/**
 * Takes away a return that a press had begun to open when its backend died. Until it is confirmed it is
 * a change of the order that is open, which stops everything else of the order.
 */
async function undoHalfOpened(container: MedusaContainer, orderId: string): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: changes } = await query.graph({
    entity: "order_change",
    fields: ["return_id"],
    filters: {
      order_id: orderId,
      change_type: OrderChangeType.RETURN_REQUEST,
      status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
    },
  })
  const return_id = (changes as unknown as { return_id?: string | null }[])[0]?.return_id
  if (!return_id) return
  const { data } = await query.graph({
    entity: "return",
    fields: ["metadata"],
    filters: { id: return_id },
  })
  const { metadata } = (data[0] ?? {}) as { metadata?: Record<string, unknown> | null }
  if (!metadata?.[CAME_BACK]) return
  await cancelReturnRequestWorkflow(container).run({ input: { return_id } })
}

/**
 * The operator's press of Receive the parcel: opens Medusa's own return for the pieces that came back,
 * and answers its id, for Medusa's Receive items to go on with. A second press, in another tab or after
 * a crash, answers the return that the first one opened. Nothing else moves the order's parcel or its
 * money meanwhile.
 */
export async function receiveParcel(
  container: MedusaContainer,
  orderId: string,
  userId: string
): Promise<string> {
  let returnId = ""
  await markParcel(container, orderId, async () => {
    await undoHalfOpened(container, orderId)
    const shipments = await container
      .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
      .listShipments({ order_id: orderId })
    const { order, back } = await readBack(container, orderId, shipments)
    const number = `Order #${Number(order.display_id)}`
    if (!back) {
      throw refused(
        `Nothing was opened. ${number} has no parcel that came back and isn't received. Reload the page.`
      )
    }
    const open = await openChangeOf(container, orderId)
    // A receive that was left open is the return's own, and Medusa's page goes on with it.
    if (open && !(back.return_id && open === "a return")) {
      throw refused(
        `${number} has ${open} that isn't finished, so its parcel can't be received. Confirm it or cancel it first, and press Receive the parcel again.`
      )
    }
    if (back.return_id) {
      returnId = back.return_id
      return
    }
    if (recordsCapture(order) && awaitsItsCash(order, shipments)) {
      throw refused(
        `${number} records its cash as paid, and the courier brought its parcel back. Have the store take that cash back first: “A parcel that came back after it was delivered” in deploy/README.md says how.`
      )
    }
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const [{ data: reasons }, location_id] = await Promise.all([
      query.graph({
        entity: "return_reason",
        fields: ["id"],
        filters: { value: RTO_RETURN_REASON.value },
      }),
      findWarehouseId(query),
    ])
    const reason_id = reasons[0]?.id
    if (!reason_id || !location_id) {
      throw refused(
        `${number} can't be received: the store has no ${reason_id ? "warehouse" : `return reason “${RTO_RETURN_REASON.label}”`}. setup-store makes one.`
      )
    }
    const { result } = await openParcelReturnWorkflow(container).run({
      input: {
        order_id: orderId,
        location_id,
        reason_id,
        pieces: [...back.pieces],
        user_id: userId,
      },
    })
    returnId = result
  })
  return returnId
}
