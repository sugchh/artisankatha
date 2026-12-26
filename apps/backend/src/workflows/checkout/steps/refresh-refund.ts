import type { PaymentAttemptStatus, RefundStatus } from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { tellOfAttemptRefund } from "../../../lib/attempt-refunds"
import { now } from "../../../lib/clock"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"
import { readGatewayRefund } from "../../../modules/checkout/gateway"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type RefreshRefundInput = Readonly<{ attempt_id: string }>

/** What the attempt becomes for each status Razorpay gives its refund. */
const ATTEMPT_STATUS_OF: Readonly<Record<RefundStatus, PaymentAttemptStatus>> = {
  pending: "refund_pending",
  processed: "refunded",
  failed: "refund_failed",
}

// The job's read of a pending refund (ADR 0138): the attempt is `refunded` only once Razorpay says
// the refund is processed, with the UTR or ARN the bank gave it, which a shopper's bank can trace.
// A refund Razorpay failed is `refund_failed`, and since when. The operator is told, that day and each day
// that the job finds it so (ADR 0200). One still pending, or a Razorpay that can't be read, leaves the
// attempt for the next tier. Never undone: the columns record what Razorpay said.
export const refreshRefundStep = createStep(
  "refresh-refund",
  async ({ attempt_id }: RefreshRefundInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const attempt = await checkout.retrievePaymentAttempt(attempt_id)
    const refund = attempt.status === "refund_pending" ? await readGatewayRefund(attempt) : null
    if (refund === null || refund === "unavailable") {
      return new StepResponse<PaymentAttemptRow>(attempt)
    }
    if (refund.status === "failed") {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      await tellOfAttemptRefund(logger, attempt_id, "razorpay_failed")
    }
    const updated = await checkout.updatePaymentAttempts({
      id: attempt_id,
      refund_status: refund.status,
      utr_or_arn: refund.utr_or_arn ?? attempt.utr_or_arn,
      status: ATTEMPT_STATUS_OF[refund.status],
      ...(refund.status === "failed" && { refund_failing_since: now() }),
    })
    return new StepResponse<PaymentAttemptRow>(updated)
  }
)
