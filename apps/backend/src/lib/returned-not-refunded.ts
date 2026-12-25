import { formatINR, paise, type Paise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, OrderStatus } from "@medusajs/framework/utils"

import {
  PARCEL_FULFILMENT_FIELDS,
  shipmentOf,
  type FulfilmentRow,
  type ParcelShipmentRow,
} from "../modules/logistics/shipping"
import type { FollowUpTry } from "./finish-follow-ups"
import {
  PAYMENT_METHOD_FIELDS,
  isPaidOnline,
  leftToGiveBack,
  readOrderShipments,
  type OrderOfPayment,
  type OrderPayment,
  type PaymentCollections,
} from "./order-view"
import { redisClient } from "./redis"
import { OWED_FIELDS, owedNow, type RefundSums, type ReturnLine } from "./refund-work"
import { LEAST_REFUND_PAISE, type PaymentMoney } from "./refunds-owed"
import { reportFailure } from "./report"

// The operator's word of a parcel that is back in the warehouse while its shopper waits for the money
// (ADR 0206). The refund is the operator's to start, and the order's page has said since the parcel turned
// round that it comes. So the follow-up job tells of it once a day for as long as it is so, with none of
// the ends that its other work has, and changes nothing.
//
// It looks at each order with a parcel back once a day, whatever it finds: such orders are only ever
// more, and nearly all of them are in cash or refunded long ago. When it last did is kept in Redis under
// the order's id. A Redis that was emptied costs a report too early, and never one that doesn't come.

const DAY_MS = 24 * 60 * 60_000
/** A run can start a moment sooner after a day than the one before it (follow-ups.ts). */
const SLACK_MS = 2 * 60_000

/** An order as the rule reads it. */
export type ReturnedOrder = PaymentCollections<
  OrderPayment & PaymentMoney & Readonly<{ provider_id: string }>
> &
  OrderOfPayment &
  RefundSums &
  Readonly<{
    status: string
    items?: readonly (ReturnLine | null)[] | null
    fulfillments?: readonly (FulfilmentRow | null)[] | null
  }>

const ORDER_FIELDS = [
  "id",
  "status",
  ...PAYMENT_METHOD_FIELDS,
  "payment_collections.payments.captures.amount",
  "payment_collections.payments.refunds.amount",
  ...OWED_FIELDS,
  ...PARCEL_FULFILMENT_FIELDS,
] as const

/**
 * What the shopper waits for of an order with a parcel back in the warehouse, in paise. Once all of its
 * parcels are back, that is all that the payment has left, the delivery included, as the order's page says.
 * Beside a parcel that isn't, it is what Medusa says is owed, which counts the pieces once they are received.
 * Less than Razorpay's least refund can't go back.
 */
export function owedForReturned(
  order: ReturnedOrder,
  shipments: readonly ParcelShipmentRow[]
): Paise {
  if (order.status === OrderStatus.CANCELED || !isPaidOnline(order)) return paise(0)
  const parcels = (order.fulfillments ?? []).flatMap((parcel) =>
    parcel && !parcel.canceled_at ? [parcel] : []
  )
  const back = parcels.filter((parcel) => shipmentOf(shipments, parcel)?.stage === "rto")
  if (back.length === 0) return paise(0)
  if (back.length === parcels.length) return leftToGiveBack(order)
  const owed = owedNow(order, order.items ?? [])
  return owed < LEAST_REFUND_PAISE ? paise(0) : owed
}

/** The same of some orders, by their ids, as they stand now. */
export async function readOwedForReturned(
  container: MedusaContainer,
  orderIds: readonly string[]
): Promise<ReadonlyMap<string, Paise>> {
  const [{ data }, shipments] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: [...ORDER_FIELDS],
      filters: { id: [...orderIds] },
    }),
    readOrderShipments(container, orderIds),
  ])
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const orders = data as unknown as (ReturnedOrder & Readonly<{ id: string }>)[]
  return new Map(
    orders.map((order) => [
      order.id,
      owedForReturned(
        order,
        shipments.filter(({ order_id }) => order_id === order.id)
      ),
    ])
  )
}

/** Tells of each order whose turn it is and whose shopper waits. */
export async function tellOfReturned(container: MedusaContainer, at: Date): Promise<FollowUpTry[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: back } = await query.graph({
    entity: "shipment",
    fields: ["order_id"],
    filters: { stage: "rto" },
  })
  const ids = await notLookedAt([...new Set(back.map(({ order_id }) => order_id))], at)
  if (ids.length === 0) return []
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const tries: FollowUpTry[] = []
  for (const [id, owed] of await readOwedForReturned(container, ids)) {
    if (owed > 0) {
      const why = `A parcel of this order is back in the warehouse, and ${formatINR(owed)} is still to go back to the shopper`
      reportFailure(logger, "returned_not_refunded", { order_id: id }, why)
      tries.push({ key: `returned:${id}`, outcome: "reported" })
    }
    await redisClient().set(lookedKey(id), at.getTime(), "PX", DAY_MS)
  }
  return tries
}

/** Where Redis has when an order was last looked at. */
const lookedKey = (orderId: string) => `returned-looked:${orderId}`

/** Those of these orders that weren't looked at in the last day. */
async function notLookedAt(orderIds: readonly string[], at: Date): Promise<string[]> {
  if (orderIds.length === 0) return []
  const times = await redisClient().mget(orderIds.map(lookedKey))
  return orderIds.filter((_, index) => at.getTime() - Number(times[index]) >= DAY_MS - SLACK_MS)
}
