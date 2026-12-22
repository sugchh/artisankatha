import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { reportFailure } from "../../../lib/report"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"
import { readCartOrder } from "../../../modules/checkout/cart"
import { refundGatewayPayment, type GatewayRefund } from "../../../modules/checkout/gateway"
import type CheckoutModuleService from "../../../modules/checkout/service"
import { RazorpayError } from "../../../modules/razorpay/client"

export type RefundWithGatewayInput = Readonly<{
  attempt_id: string
  /**
   * The status the caller found the attempt in: `refund_pending` for settle and the job,
   * `refund_failed` for the operator's refund-attempt. The refund is made from that status alone.
   */
  from: "refund_pending" | "refund_failed"
}>

/** Why a refund failed, as its log line names it: never Razorpay's own words. */
type FailureCause = "razorpay_refused" | "razorpay_failed" | "razorpay_unavailable" | "not_sent"

export type RefundWithGatewayResult = Readonly<{
  attempt: PaymentAttemptRow
  /** Razorpay holds a refund of the payment now, made or found under the receipt. */
  taken: boolean
}>

// The refund's one call to Razorpay and what it answered (ADR 0138), under the attempt's lock and
// its one receipt, at optimum speed. The obligation (`refund_pending`, why, the payment and the
// receipt) is written before, by settle; this step writes Razorpay's answer:
//
// - Razorpay took the refund, or already held one under the receipt: its id and status, and when,
//   which the follow-up job counts the refund email's 3 days from (ADR 0167). The attempt stays
//   `refund_pending`, even for a refund answered processed, since it becomes `refunded` only when
//   the job's later read finds it processed.
// - Razorpay couldn't be reached (a timeout, a 5xx or a 429): nothing, so the job makes the refund
//   again under the same receipt, where a refund Razorpay made before the answer was lost is found
//   rather than made twice.
// - Razorpay refused or failed it, or it was never sent (no payment, receipt or Razorpay account):
//   `refund_failed`, reported with the attempt's id, which the job never tries again; the operator
//   runs refund-attempt once the cause is fixed. The log gives a fixed cause and Sentry Razorpay's
//   own words (ADR 0150).
//
// An attempt whose order exists is never refunded, whoever asks: the step reports `refund_blocked`
// and changes nothing. Neither is one that has moved on from the caller's status, such as a refund
// Razorpay refused while the job waited for the lock, or a pending one Razorpay already answered.
// `last_error` keeps why the payment is refunded, which the refund email is worded from. Never
// undone: the columns record what Razorpay said, and a second run finds the refund by its receipt.
export const refundWithGatewayStep = createStep(
  "refund-with-gateway",
  async ({ attempt_id, from }: RefundWithGatewayInput, { container }) => {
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
    let cause: FailureCause | null = null
    let refused: unknown
    try {
      refund = await refundGatewayPayment(attempt)
      if (refund.status === "failed") cause = "razorpay_failed"
    } catch (error) {
      refused = error
      if (!(error instanceof RazorpayError)) cause = "not_sent"
      else if (error.kind === "refused") cause = "razorpay_refused"
      else if (from === "refund_pending") return unchanged
      else cause = "razorpay_unavailable"
    }
    if (cause) reportFailure(logger, "refund_failed", { attempt_id }, refused ?? cause, cause)
    const updated = await checkout.updatePaymentAttempts({
      id: attempt_id,
      ...(refund && {
        refund_id: refund.refund_id,
        refund_status: refund.status,
        utr_or_arn: refund.utr_or_arn,
      }),
      ...(!cause && { refund_taken_at: now() }),
      status: cause ? "refund_failed" : "refund_pending",
    })
    return new StepResponse<RefundWithGatewayResult>({ attempt: updated, taken: cause === null })
  }
)
