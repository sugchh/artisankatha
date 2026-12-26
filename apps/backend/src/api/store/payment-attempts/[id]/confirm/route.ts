import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  RazorpayCheckoutFields,
  SIGNATURE_REFUSED,
  type PaymentAttemptConfirmBody,
  type PaymentAttemptDTO,
} from "@artisankatha/shared"

import { CHECKOUT_MODULE } from "../../../../../modules/checkout"
import { attemptAnswer } from "../../../../../modules/checkout/attempt"
import type CheckoutModuleService from "../../../../../modules/checkout/service"
import { razorpayAccount } from "../../../../../modules/razorpay/account"
import { isSigned } from "../../../../../modules/razorpay/signature"
import { settlePaymentAttemptWorkflow } from "../../../../../workflows/checkout/settle-payment-attempt"

// POST /store/payment-attempts/:id/confirm (ADR 0137): the checkout asks, after Razorpay's window,
// for the attempt to be settled. The middlewares have checked that the caller's session holds the
// attempt's cart (ADR 0098), counted the call and read the body. When the browser hands back
// Razorpay's fields, their signature must sign this attempt's Razorpay order; one that doesn't is
// refused as bad data. Nothing else the browser sent is trusted: settle reads the payment from
// Razorpay itself, so a confirm may be asked again. The answer is the attempt: with its order once
// converted, or as it stands while the payment hasn't reached Razorpay, so the checkout can say it
// is checking. It says when Razorpay couldn't be asked, since the checkout asks with no fields once its
// payment window is gone, to hear whether anybody paid (ADR 0203).
export async function POST(
  req: MedusaStoreRequest<PaymentAttemptConfirmBody>,
  res: MedusaResponse<PaymentAttemptDTO>
) {
  const checkout = req.scope.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const attempt = await checkout.retrievePaymentAttempt(req.params.id)
  // The body is the strict empty object, or Razorpay's three fields.
  const fields = RazorpayCheckoutFields.safeParse(req.validatedBody)
  if (fields.success && !signsAttempt(attempt.razorpay_order_id, fields.data)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, SIGNATURE_REFUSED)
  }
  const { result } = await settlePaymentAttemptWorkflow(req.scope).run({
    input: { attempt_id: attempt.id, place_cod_order: true },
  })
  res.json(attemptAnswer(result.attempt, { unread: result.unread }))
}

/** Whether Razorpay's fields name the attempt's own order and carry the key secret's signature of it. */
function signsAttempt(orderId: string | null, fields: RazorpayCheckoutFields): boolean {
  const account = razorpayAccount()
  if (!account || !orderId || fields.razorpay_order_id !== orderId) return false
  return isSigned(orderId, fields, account.keySecret)
}
