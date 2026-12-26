import { istDate } from "@artisankatha/shared"
import type { Logger } from "@medusajs/framework/types"

import { now } from "./clock"
import { reportFailure } from "./report"
import { notToldYet } from "./report-once"

/** Why an attempt's refund failed, as its log line names it: never Razorpay's own words. */
export type RefundFailure =
  "razorpay_refused" | "razorpay_failed" | "razorpay_unavailable" | "not_sent"

/** What Sentry says of one that Razorpay took and then failed. The guide has the command. */
const FAILED_AFTERWARDS =
  "Razorpay took the refund and failed it afterwards. The store doesn't send it again by itself: run refund-attempt"

/**
 * Tells the operator that the refund of a payment that made no order failed (ADR 0200). The job tries it
 * again and again, and they are told once a day, by the day in India as Sentry's issue is. Whoever ran
 * refund-attempt reads why in the log, however often they were told.
 */
export async function tellOfAttemptRefund(
  logger: Pick<Logger, "error">,
  attempt_id: string,
  why: RefundFailure,
  {
    cause = FAILED_AFTERWARDS,
    by_hand = false,
  }: Readonly<{ cause?: unknown; by_hand?: boolean }> = {}
): Promise<void> {
  const untold = await notToldYet(`attempt-refund:${attempt_id}:${istDate(now())}`)
  if (untold || by_hand) reportFailure(logger, "refund_failed", { attempt_id }, cause, why)
}
