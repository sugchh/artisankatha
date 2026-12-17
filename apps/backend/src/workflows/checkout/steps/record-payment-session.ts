import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type RecordPaymentSessionInput = Readonly<{
  attempt_id: string
  session: Readonly<{ id: string; data?: Record<string, unknown> | null }>
}>

// The attempt remembers its payment session and, paying online, the Razorpay order the provider
// made for it (ADR 0137), so settle reads that order's payments and the confirm route checks the
// order the browser names. Undoing it forgets both.
export const recordPaymentSessionStep = createStep(
  "record-payment-session",
  async ({ attempt_id, session }: RecordPaymentSessionInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const razorpayOrderId = session.data?.["razorpay_order_id"]
    const attempt = await checkout.updatePaymentAttempts({
      id: attempt_id,
      payment_session_id: session.id,
      razorpay_order_id: typeof razorpayOrderId === "string" ? razorpayOrderId : null,
    })
    return new StepResponse<PaymentAttemptRow, string>(attempt, attempt_id)
  },
  async (attemptId, { container }) => {
    if (!attemptId) return
    await container
      .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
      .updatePaymentAttempts({ id: attemptId, payment_session_id: null, razorpay_order_id: null })
  }
)
