import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { scriptArguments } from "../config/env"
import { CHECKOUT_MODULE } from "../modules/checkout"
import type { PaymentAttemptRow } from "../modules/checkout/attempt"
import type CheckoutModuleService from "../modules/checkout/service"
import { refundPaymentAttemptWorkflow } from "../workflows/checkout/refund-payment-attempt"

// The operator's own try at a refund that failed (ADR 0138), once the cause its `refund_failed` line
// names is fixed, such as a balance topped up or a key restored. The job tries one that Razorpay refused
// by itself, for 30 days, so this sends it sooner, or later than that. One that Razorpay took and then
// failed goes again by this alone (ADR 0200). It is the same refund workflow under the attempt's lock,
// from `refund_failed` alone, with the same receipt, so a refund Razorpay already made is found rather
// than made twice. Once Razorpay takes it the attempt is `refund_pending`, the shopper's refund email
// goes out, unless they had it before, and the job's next read marks it refunded. Any other status is
// refused: a live attempt is settle's, a pending refund the job's. Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/refund-attempt.ts pa_01K…

const ATTEMPT_ID = /^pa_[0-9A-Z]+$/

export default async function refundAttempt({ container, args }: ExecArgs): Promise<void> {
  const given = [...args, ...scriptArguments(process.argv)]
  const [attemptId] = given
  if (given.length !== 1 || !attemptId || !ATTEMPT_ID.test(attemptId)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "refund-attempt takes one payment attempt's id, such as pa_01K…: npx medusa exec ./src/scripts/refund-attempt.ts <attempt id>"
    )
  }
  const attempt = await runRefundAttempt(container, attemptId)
  if (attempt.status !== "refund_pending" && attempt.status !== "refunded") {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `refund-attempt ${attemptId}: no refund was made, and the attempt is ${attempt.status}; the refund_failed or refund_blocked line above names why`
    )
  }
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info(
      `refund-attempt ${attemptId}: ${attempt.status}, Razorpay refund ${attempt.refund_id}; the job marks it refunded once Razorpay has processed it`
    )
}

/** The second try behind the arguments, so a test runs it with the container. */
export async function runRefundAttempt(
  container: MedusaContainer,
  attemptId: string
): Promise<PaymentAttemptRow> {
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const [attempt] = await checkout.listPaymentAttempts({ id: attemptId })
  if (!attempt) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `No payment attempt ${attemptId}`)
  }
  if (attempt.status !== "refund_failed") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `refund-attempt re-drives a refund_failed attempt; ${attemptId} is ${attempt.status}`
    )
  }
  // Medusa answers before the workflow's event is in Redis, and calls onFinish once it is there
  // (2.23.1). `medusa exec` ends the process as soon as the script returns, so without this wait the
  // event is lost, and the shopper's email comes only from the follow-up job (ADR 0168).
  let queued = () => {}
  const eventInRedis = new Promise<void>((resolve) => (queued = resolve))
  const { result } = await refundPaymentAttemptWorkflow(container).run({
    input: { attempt_id: attemptId, from: "refund_failed", by_hand: true },
    events: { onFinish: queued },
  })
  // After the run, never beside it: a run that fails throws, and may never call onFinish.
  await eventInRedis
  return result
}
