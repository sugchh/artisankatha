import type { Logger } from "@medusajs/framework/types"

import { LOOK_BACK_MS, type HalfMade, type HalfMadeReport } from "./follow-ups"
import { redisClient } from "./redis"
import { reportFailure } from "./report"

// The operator's word of a half-made order (ADR 0164, ADR 0168): one report for each order, once an
// hour, and nothing written on the order. When each was last reported is kept in Redis under the
// order's own id. Its payment attempt can't keep it: a leftover copy shares its attempt with the
// order made after it, whose emails would wait for the copy's hour. A Redis that was emptied costs
// one report too early.

/** Where Redis keeps when an order was last reported, in ms. */
const reportKey = (orderId: string) => `half-made-order:${orderId}`

/** What each of the three is, for the operator. deploy/README.md says what to do. */
const SENTENCES: Readonly<Record<HalfMade["kind"], string>> = {
  no_payment: "The backend died as it made this order: no payment is recorded on it",
  leftover_copy:
    "The backend died as it made this order: it is a leftover copy that its payment attempt doesn't name",
  no_reservation:
    "A piece of this order isn't reserved, so the shop can sell it to somebody else, and the order can't be shipped",
}

/** When each of these orders was last reported. One that never was has no row. */
export async function readHalfMadeReports(orderIds: readonly string[]): Promise<HalfMadeReport[]> {
  if (orderIds.length === 0) return []
  const times = await redisClient().mget(orderIds.map(reportKey))
  return orderIds.flatMap((order_id, index) => {
    const at = times[index]
    return at ? [{ order_id, at: new Date(Number(at)) }] : []
  })
}

/** Reports a half-made order, and keeps when. */
export async function reportHalfMade(
  logger: Pick<Logger, "error">,
  order: Readonly<{ order_id: string; attempt_id: string }> & HalfMade,
  at: Date
): Promise<void> {
  const { order_id, attempt_id, kind, attempt_order } = order
  const ids = { order_id, kind, attempt_order, attempt_id }
  reportFailure(logger, "half_made_order", ids, SENTENCES[kind])
  await redisClient().set(reportKey(order_id), at.getTime(), "PX", LOOK_BACK_MS)
}
