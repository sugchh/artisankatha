import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { PaymentAttemptDTO } from "@artisankatha/shared"

import { CHECKOUT_MODULE } from "../../../../modules/checkout"
import { attemptAnswer } from "../../../../modules/checkout/attempt"
import type CheckoutModuleService from "../../../../modules/checkout/service"

// GET /store/payment-attempts/:id (ADR 0138): the attempt as it stands, for the page that waits
// for a payment, which asks every 3 seconds for a minute. It reads and never settles: the confirm,
// Razorpay's webhook and the job that finishes late payments turn a paid attempt into its order.
// The middlewares have counted the call by the shopper's address and checked that the caller's
// session holds the attempt's cart (ADR 0098), so anyone else gets 404, as for an attempt that
// doesn't exist. The answer is the confirm's: the order once the attempt converted.
export async function GET(req: MedusaStoreRequest, res: MedusaResponse<PaymentAttemptDTO>) {
  const checkout = req.scope.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  res.json(attemptAnswer(await checkout.retrievePaymentAttempt(req.params.id)))
}
