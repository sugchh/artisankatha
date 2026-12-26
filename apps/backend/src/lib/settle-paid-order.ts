import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import type CheckoutModuleService from "../modules/checkout/service"
import { razorpayAccount } from "../modules/razorpay/account"
import { settlePaymentAttemptWorkflow } from "../workflows/checkout/settle-payment-attempt"
import { reportFailure, reportFollowUp } from "./report"
import { notToldYet } from "./report-once"
import type { Run } from "./tries"

/**
 * Settles the attempt of a Razorpay order that Razorpay says was paid (ADR 0190): into its order, or
 * into a refund, and it tells the operator of a payment beside the one that made the order. An
 * attempt that has ended is looked at too. A payment that no attempt names is told to the operator.
 *
 * Settle asks Razorpay what was paid, and believes no delivery. When it can't ask, or can't decide yet,
 * this throws, and is tried again: the job comes back to an open attempt within minutes, but to one that
 * has ended only once.
 */
export async function settlePaidOrder(
  container: MedusaContainer,
  razorpayOrderId: string,
  run?: Run
): Promise<void> {
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const [attempt] = await checkout.listPaymentAttempts({ razorpay_order_id: razorpayOrderId })
  const attempt_id = attempt?.id
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    if (!attempt_id) return await tellUnknown(logger, razorpayOrderId)
    const { result } = await settlePaymentAttemptWorkflow(container).run({
      input: { attempt_id, place_cod_order: false, closed_too: true },
    })
    if (result.unread) {
      const why =
        "Nothing is decided yet of a payment that Razorpay told the store of: it couldn't be asked, or a cash order of the same bag is being placed"
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, why)
    }
  } catch (error) {
    const ids = attempt_id ? { attempt_id } : { razorpay_order_id: razorpayOrderId }
    reportFollowUp(logger, "reconcile_failed", ids, error, run)
    throw error
  }
}

/**
 * Tells the operator of the money that Razorpay holds on an order that no attempt names: a database
 * brought back from a dump lacks the attempts made since, and a window that was open meanwhile can
 * still take a payment. The store never gives it back by itself, since its parcel may have left before
 * the restore. `started_as` is the receipt of the Razorpay order, the id of the attempt that asked for
 * it, and no attempt's id for one that the store never made, such as a payment link's.
 */
async function tellUnknown(logger: Logger, razorpay_order_id: string): Promise<void> {
  const account = razorpayAccount()
  if (!account) return
  // Razorpay lists no payment of an order that it doesn't know, and refuses to read that order.
  const payments = await account.api.orderPayments(razorpay_order_id)
  const held = payments.filter(
    ({ order_id, status }) =>
      order_id === razorpay_order_id && (status === "captured" || status === "authorized")
  )
  if (held.length === 0) return
  const order = await account.api.order(razorpay_order_id)
  const ids = held.map(({ id }) => id).join(", ")
  if (!(await notToldYet(`unknown-payment:${razorpay_order_id}:${order.receipt}:${ids}`))) return
  reportFailure(
    logger,
    "razorpay_unknown_payment",
    { razorpay_order_id, payments: ids, started_as: order.receipt },
    "Razorpay holds a payment that no payment attempt of the store's names, so no order comes of it and nothing gives it back"
  )
}
