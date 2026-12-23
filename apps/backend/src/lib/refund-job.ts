import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { readCancelling } from "./cancelling-orders"
import { now } from "./clock"
import type { FollowUpTry } from "./finish-follow-ups"
import { isUnderWay } from "./locks"
import {
  REFUND_ORDER_FIELDS,
  finishCancellation,
  finishRefunds,
  isRazorpayAway,
} from "./order-refunds"
import { redisClient } from "./redis"
import { REFUND_LOOK_BACK_MS, refundsToFinish, type RefundOrder } from "./refund-work"

// The follow-up job's part for refunds (ADR 0170): it finds the orders of the last 30 days whose
// refunds aren't at their end, asks the rule which of them this run looks at (refund-work.ts), and has
// each put right under its own lock (order-refunds.ts). It also finishes a Cancel order that died.
//
// When an order was last looked at is kept in Redis, under the order's id: a Redis that was emptied
// costs one look too early, and sends no refund that wasn't due.

const lookedKey = (orderId: string) => `refunds-looked:${orderId}`

/** How long the run waits for an order's refunds that a press in Admin has in hand. */
const LOCK_WAIT_S = 1

/** Looks at every order whose turn it is, until `until`. What it did, by the order. */
export async function finishEveryRefund(
  container: MedusaContainer,
  at: Date,
  until: number
): Promise<FollowUpTry[]> {
  const tries: FollowUpTry[] = []
  const run = { wait: LOCK_WAIT_S }
  const onTime = () => now().getTime() - at.getTime() <= until
  const outcomeOf = (error: unknown) => (isUnderWay(error) ? "under_way" : "failed")

  for (const { order_id, by } of await readCancelling()) {
    if (!onTime()) return tries
    const key = `cancel:${order_id}`
    const outcome = await finishCancellation(container, order_id, by, run).then(
      () => "done" as const,
      outcomeOf
    )
    tries.push({ key, outcome })
  }

  const orders = await readOrders(container, at)
  const looked = await readLooked(orders.map(({ id }) => id))
  for (const order_id of refundsToFinish(orders, looked, at)) {
    if (!onTime()) break
    const key = `refunds:${order_id}`
    let away = false
    const outcome = await finishRefunds(container, order_id, run).then(
      (changed) => (changed ? ("done" as const) : null),
      (error: unknown) => {
        away = isRazorpayAway(error)
        return outcomeOf(error)
      }
    )
    if (outcome) tries.push({ key, outcome })
    if (outcome !== "under_way") {
      await redisClient().set(lookedKey(order_id), at.getTime(), "PX", REFUND_LOOK_BACK_MS)
    }
    // The next order would only wait for the same Razorpay. It keeps its turn.
    if (away) break
  }
  return tries
}

/** The orders that were refunded or cancelled in the last 30 days. */
async function readOrders(container: MedusaContainer, at: Date): Promise<RefundOrder[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const recent = { $gte: new Date(at.getTime() - REFUND_LOOK_BACK_MS) }
  const { data: refunds } = await query.graph({
    entity: "refund",
    fields: ["payment.payment_collection.order.id"],
    filters: { created_at: recent },
  })
  const refunded = refunds.flatMap(({ payment }) => payment?.payment_collection?.order?.id ?? [])
  const { data } = await query.graph({
    entity: "order",
    fields: [...REFUND_ORDER_FIELDS],
    filters: {
      is_draft_order: false,
      $or: [{ canceled_at: recent }, { id: [...new Set(refunded)] }],
    },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data as unknown as RefundOrder[]
}

/** When each of these orders was last looked at. One that never was isn't there. */
async function readLooked(orderIds: readonly string[]): Promise<Map<string, Date>> {
  if (orderIds.length === 0) return new Map()
  const times = await redisClient().mget(orderIds.map(lookedKey))
  return new Map(
    orderIds.flatMap((id, index) => {
      const at = times[index]
      return at ? [[id, new Date(Number(at))] as const] : []
    })
  )
}
