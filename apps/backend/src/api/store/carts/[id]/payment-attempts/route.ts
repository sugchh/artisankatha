import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { PaymentAttemptAnswer, PaymentAttemptBody } from "@artisankatha/shared"

import { placeCodOrderWorkflow } from "../../../../../workflows/checkout/place-cod-order"

// POST /store/carts/:id/payment-attempts: places a cash-on-delivery order in one request (ADR 0100).
// The middlewares have checked whose cart it is, counted the press, and read the body. Paying
// online joins this route with the payment hold (slice 58).
export async function POST(
  req: MedusaStoreRequest<PaymentAttemptBody>,
  res: MedusaResponse<PaymentAttemptAnswer>
) {
  const input = { cart_id: req.params.id, total_paise: req.validatedBody.total_paise }
  const { result } = await placeCodOrderWorkflow(req.scope).run({ input })
  res.json({ order: result })
}
