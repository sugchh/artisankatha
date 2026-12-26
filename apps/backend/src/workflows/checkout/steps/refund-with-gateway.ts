import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { tellOfAttemptRefund, type RefundFailure } from "../../../lib/attempt-refunds"
import { now } from "../../../lib/clock"
import { reportFailure } from "../../../lib/report"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"
import { readCartOrder } from "../../../modules/checkout/cart"
import {
  refundGatewayPayment,
  refundUnlessFailed,
  type GatewayRefund,
} from "../../../modules/checkout/gateway"
import type CheckoutModuleService from "../../../modules/checkout/service"
import { RazorpayError } from "../../../modules/razorpay/client"

export type RefundWithGatewayInput = Readonly<{
  attempt_id: string
  /**
   * The status the caller found the attempt in: `refund_pending` for settle and the job, `refund_failed`
   * for the job and the operator's refund-attempt. The refund is made from that status alone.
   */
  from: "refund_pending" | "refund_failed"
  /** Whether the operator asked for it. Only then does one that Razorpay took and failed go again (ADR 0200). */
  by_hand?: boolean
}>

export type RefundWithGatewayResult = Readonly<{
  attempt: PaymentAttemptRow
  /** Razorpay holds a refund of the payment now, made or found under the receipt. */
  taken: boolean
}>

/**
 * How long a refund may go without an answer of Razorpay's before it counts as one that failed: longer than
 * a restart or a few busy minutes there, which nobody needs to hear of.
 */
const UNANSWERED_FOR_MS = 60 * 60_000

// The refund's one call to Razorpay and what it answered (ADR 0138), under the attempt's lock and
// its one receipt, at optimum speed. The obligation (`refund_pending`, why, the payment and the
// receipt) is written before, by settle; this step writes Razorpay's answer:
//
// - Razorpay took the refund, or already held one under the receipt: its id and status, and when,
//   which the follow-up job counts the refund email's 3 days from (ADR 0168). The attempt stays, or
//   becomes, `refund_pending`, even for a refund answered processed, since it becomes `refunded` only
//   when the job's later read finds it processed.
// - Razorpay gave no answer (a timeout, a 5xx or a 429): the job asks again under the same receipt,
//   where a refund Razorpay made before the answer was lost is found rather than made twice. After an
//   hour of that it counts as failed.
// - Razorpay refused it, or it was never sent (no payment, receipt or Razorpay account):
//   `refund_failed`, and since when. The job tries it again for 30 days (ADR 0200), and the operator is
//   told once a day. The log gives a fixed cause and Sentry Razorpay's own words (ADR 0150).
// - Razorpay took it and failed it: `refund_failed` too, with the refund's id. The job only looks whether
//   the money went back another way since. Nothing but refund-attempt sends it again.
//
// An attempt whose order exists is never refunded, whoever asks: the step reports `refund_blocked`
// and changes nothing. Neither is one that has moved on from the caller's status, such as a refund
// Razorpay refused while the job waited for the lock, or a pending one Razorpay already answered.
// `last_error` keeps why the payment is refunded, which the refund email is worded from. Never
// undone: the columns record what Razorpay said, and a second run finds the refund by its receipt.
export const refundWithGatewayStep = createStep(
  "refund-with-gateway",
  async ({ attempt_id, from, by_hand = false }: RefundWithGatewayInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    const attempt = await checkout.retrievePaymentAttempt(attempt_id)
    const unchanged = new StepResponse<RefundWithGatewayResult>({ attempt, taken: false })
    if (attempt.status !== from || (from === "refund_pending" && attempt.refund_id)) {
      return unchanged
    }
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const order = await readCartOrder(query, attempt.cart_id)
    if (attempt.order_id || order?.attempt_id === attempt.id) {
      reportFailure(logger, "refund_blocked", { attempt_id }, "the attempt's order exists")
      return unchanged
    }

    let refund: GatewayRefund | null = null
    let why: RefundFailure | null = null
    let cause: unknown
    try {
      refund = await (by_hand ? refundGatewayPayment(attempt) : refundUnlessFailed(attempt))
      if (refund.status === "failed") why = "razorpay_failed"
    } catch (error) {
      cause = error
      if (!(error instanceof RazorpayError)) why = "not_sent"
      else why = error.kind === "refused" ? "razorpay_refused" : "razorpay_unavailable"
    }

    const at = now()
    const since = attempt.refund_failing_since ?? at
    const waits =
      from === "refund_pending" &&
      why === "razorpay_unavailable" &&
      at.getTime() - since.getTime() < UNANSWERED_FOR_MS
    if (why && !waits) await tellOfAttemptRefund(logger, attempt_id, why, { cause, by_hand })
    const updated = await checkout.updatePaymentAttempts({
      id: attempt_id,
      ...(refund && {
        refund_id: refund.refund_id,
        refund_status: refund.status,
        utr_or_arn: refund.utr_or_arn,
      }),
      ...(!why && { refund_taken_at: at }),
      refund_failing_since: why ? since : null,
      status: why && !waits ? "refund_failed" : "refund_pending",
    })
    return new StepResponse<RefundWithGatewayResult>({ attempt: updated, taken: why === null })
  }
)
