import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import type CheckoutModuleService from "../modules/checkout/service"
import { settlePaymentAttemptWorkflow } from "../workflows/checkout/settle-payment-attempt"
import { reportFollowUp } from "./report"
import type { Run } from "./tries"

/**
 * Settles the attempt of a Razorpay order that Razorpay says was paid (ADR 0169): into its order, or
 * into a refund. A Razorpay order that no attempt made is left alone. Settle asks Razorpay what was
 * paid, and believes no delivery.
 */
export async function settlePaidOrder(
  container: MedusaContainer,
  razorpayOrderId: string,
  run?: Run
): Promise<void> {
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const [attempt] = await checkout.listPaymentAttempts({ razorpay_order_id: razorpayOrderId })
  if (!attempt) return
  const attempt_id = attempt.id
  try {
    await settlePaymentAttemptWorkflow(container).run({
      input: { attempt_id, place_cod_order: false },
    })
  } catch (error) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    reportFollowUp(logger, "reconcile_failed", { attempt_id }, error, run)
    throw error
  }
}
