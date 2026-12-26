import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { forgetGivenUp, noteGivenUp, readCancelling, readGivenUp } from "./cancelling-orders"
import { now } from "./clock"
import type { FollowUpTry } from "./finish-follow-ups"
import { isUnderWay } from "./locks"
import {
  REFUND_ORDER_FIELDS,
  finishCancellation,
  finishRefunds,
  isRazorpayAway,
  lookedKey,
} from "./order-refunds"
import { redisClient } from "./redis"
import { reportFailure } from "./report"
import {
  REFUND_LOOK_BACK_MS,
  ordersToTellOf,
  refundsToFinish,
  type RefundOrder,
} from "./refund-work"
import { readTold } from "./waiting-refunds"

// The follow-up job's part for refunds (ADR 0191): it finds the orders of the last 30 days whose
// refunds aren't at their end, asks the rule which of them this run looks at (refund-work.ts), and has
// each put right under its own lock (order-refunds.ts). It also finishes a Cancel order that died, and
// looks once a day at each order with a refund that waits for the operator, for as long as it does (ADR 0200).
//
// When an order was last looked at is kept in Redis, under the order's id: a Redis that was emptied
// costs one look too early, and sends no refund that wasn't due.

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
    await tellOfLongRun(container, order_id, outcome, at)
  }

  const orders = await readOrders(container, at)
  const waiting = await readTold(container)
  const looked = await readLooked([
    ...orders.map(({ id }) => id),
    ...waiting.map(({ order_id }) => order_id),
  ])
  const givenUp = await readGivenUp()
  const due = [...refundsToFinish(orders, looked, at), ...ordersToTellOf(waiting, looked, at)]
  for (const order_id of new Set([...givenUp, ...due])) {
    if (!onTime()) break
    // Before the look: the run that was given up can note the order again while this goes on.
    if (givenUp.includes(order_id)) await forgetGivenUp(order_id)
    const key = `refunds:${order_id}`
    let away = false
    const outcome = await finishRefunds(container, order_id, run).then(
      ({ outcome }) => outcome,
      (error: unknown) => {
        away = isRazorpayAway(error)
        return outcomeOf(error)
      }
    )
    if (outcome) tries.push({ key, outcome })
    if (givenUp.includes(order_id) && outcome && outcome !== "done") await noteGivenUp(order_id)
    await tellOfLongRun(container, order_id, outcome, at)
    if (outcome !== "under_way") {
      await redisClient().set(lookedKey(order_id), at.getTime(), "PX", REFUND_LOOK_BACK_MS)
    }
    // The next order would only wait for the same Razorpay. It keeps its turn.
    if (away) break
  }
  return tries
}

/** Since when the job has found an order's refunds in other hands, run after run. */
const inHandKey = (orderId: string) => `refunds-in-hand:${orderId}`
/** Longer than a run can last (lease.ts), and one that the job met near its end is over by then. */
const LONG_MS = 10 * 60_000
const FORGET_MS = 24 * 60 * 60_000
const IN_HAND =
  "Another run has had this order's refunds in hand for longer than any may, so nothing of them is done. Restart the backend"

/**
 * Tells of an order whose refunds another run has had in hand for longer than any run may. Each run ends
 * by itself, so this is one that doesn't, and until it does nobody gives the order's money back.
 */
async function tellOfLongRun(
  container: MedusaContainer,
  order_id: string,
  outcome: FollowUpTry["outcome"] | null,
  at: Date
): Promise<void> {
  const key = inHandKey(order_id)
  if (outcome !== "under_way") {
    await redisClient().del(key)
    return
  }
  await redisClient().set(key, at.getTime(), "PX", FORGET_MS, "NX")
  const minutes = Math.round((at.getTime() - Number(await redisClient().get(key))) / 60_000)
  if (minutes * 60_000 < LONG_MS) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  // The same words each time, which Sentry hears twice a day (ADR 0150). The log says for how long.
  const why = `${IN_HAND}. ${minutes} minutes by now`
  reportFailure(logger, "refund_failed", { order_id }, IN_HAND, why)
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
