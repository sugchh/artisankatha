import { formatINR } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { now } from "./clock"
import { redisClient } from "./redis"
import type { FailedRefund } from "./refund-work"
import { reportFailure } from "./report"

// The operator's word of a refund that Razorpay took and then failed (ADR 0199). Nothing sends it by
// itself, so it is told once a day for as long as the follow-up job looks at it. A press of Send it again
// tells nothing: whoever pressed it knows. When it was last told is kept in Redis under the refund's id: a
// Redis that was emptied costs a report too early, and never one that doesn't come.

/** Less than a day: the job looks at an older one once a day, and not at the same second. */
const DAILY_MS = 23 * 60 * 60_000

const toldKey = (refundId: string) => `failed-refund-told:${refundId}`

function wordsOf({ left, beside }: FailedRefund): string {
  const amount = formatINR(left)
  const said = `Razorpay took a refund and failed it afterwards, so ${amount} is still to go to the shopper. The store doesn't send it by itself`
  const press = "press Send it again under Order operations on the order's page"
  return beside === undefined
    ? `${said}: ${press}`
    : `${said}. ${formatINR(beside)} went back from Razorpay's dashboard as well, which may have been for it too, so ${press} only if the ${amount} is still to go`
}

/** Tells of one, unless it was told in the last day. One that failed just now is told whenever that was. */
export async function tellOfFailed(
  container: MedusaContainer,
  orderId: string,
  refund: FailedRefund,
  isNew: boolean
): Promise<boolean> {
  const key = toldKey(refund.row.id)
  const at = now().getTime()
  if (!isNew && at - Number(await redisClient().get(key)) < DAILY_MS) return false
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  reportFailure(logger, "refund_failed", { order_id: orderId }, wordsOf(refund))
  await redisClient().set(key, at, "PX", DAILY_MS)
  return true
}

/** Has the next look tell of one again, when nobody could say whether it went. */
export async function tellAgain(refundId: string): Promise<void> {
  await redisClient().del(toldKey(refundId))
}
