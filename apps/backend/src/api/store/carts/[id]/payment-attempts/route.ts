import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { PaymentAttemptBody, PaymentAttemptDTO } from "@artisankatha/shared"

import { settlePaidBag } from "../../../../../lib/paid-bag"
import { attemptAnswer } from "../../../../../modules/checkout/attempt"
import { placeCodOrderWorkflow } from "../../../../../workflows/checkout/place-cod-order"
import { settlePaymentAttemptWorkflow } from "../../../../../workflows/checkout/settle-payment-attempt"
import { startPaymentAttemptWorkflow } from "../../../../../workflows/checkout/start-payment-attempt"

// POST /store/carts/:id/payment-attempts (ADR 0137): starts the bag's payment and its ten-minute
// hold, or answers the one already live, and for cash on delivery places the order in the same
// request (ADR 0100). The middlewares have checked whose cart it is, counted the press, read the
// body and, for cash, asked Cloudflare about the security check. A payment online that is there already
// comes before all else, for both ways to pay, and also while ordering is paused (ADR 0196). The answer
// is the attempt, with Razorpay's fields while a payment online is live and the order once there is one.
// When Razorpay's webhook made the order before the attempt heard of it, settle converts the attempt to
// it first.
export async function POST(
  req: MedusaStoreRequest<PaymentAttemptBody>,
  res: MedusaResponse<PaymentAttemptDTO>
) {
  const { provider, total_paise } = req.validatedBody
  const cart_id = req.params.id
  const paid = await settlePaidBag(req.scope, cart_id, provider)
  if (paid) {
    res.json(attemptAnswer(paid, { paid: true }))
    return
  }
  if (provider === "cod") {
    const { result } = await placeCodOrderWorkflow(req.scope).run({
      input: { cart_id, total_paise },
    })
    res.json(attemptAnswer(result))
    return
  }
  const { result } = await startPaymentAttemptWorkflow(req.scope).run({
    input: { cart_id, provider, total_paise },
  })
  if (!result.ordered || result.attempt.status === "converted") {
    res.json(attemptAnswer(result.attempt))
    return
  }
  const { result: settled } = await settlePaymentAttemptWorkflow(req.scope).run({
    input: { attempt_id: result.attempt.id, place_cod_order: true },
  })
  res.json(attemptAnswer(settled.attempt))
}
