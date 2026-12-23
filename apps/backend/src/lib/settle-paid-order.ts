import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import type CheckoutModuleService from "../modules/checkout/service"
import { settlePaymentAttemptWorkflow } from "../workflows/checkout/settle-payment-attempt"
import { reportFollowUp } from "./report"
import type { Run } from "./tries"

/**
 * Settles the attempt of a Razorpay order that Razorpay says was paid (ADR 0169): into its order, or
 * into a refund, and it tells the operator of a payment beside the one that made the order. An
 * attempt that has ended is looked at too. A Razorpay order that no attempt made is left alone.
 *
 * Settle asks Razorpay what was paid, and believes no delivery. When it can't ask, this throws, and
 * is tried again: the job comes back to an open attempt within minutes, but to one that has ended
 * only once.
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
    const { result } = await settlePaymentAttemptWorkflow(container).run({
      input: { attempt_id, place_cod_order: false, closed_too: true },
    })
    if (result.unread) {
      const why = "Razorpay couldn't be asked about a payment that it told the store of"
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, why)
    }
  } catch (error) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    reportFollowUp(logger, "reconcile_failed", { attempt_id }, error, run)
    throw error
  }
}
