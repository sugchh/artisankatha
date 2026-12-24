import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { findOrderless } from "../../../lib/orderless"
import { reportFailure } from "../../../lib/report"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type CheckoutModuleService from "../../../modules/checkout/service"

const GONE =
  "The order that this attempt became isn't there any more: the store makes it again, or gives the payment back"

export type ReopenOrderlessInput = Readonly<{ attempt_id: string }>

// Opens an attempt again that became an order which isn't there any more (ADR 0167): Medusa deletes an
// order that it undoes, and an attempt that says it has one would never be looked at again while Razorpay
// keeps the money. The operator is told, and settle goes on with it as with any other that is settling: its
// order is made again, or its payment goes back. Never undone: the attempt has no order either way.
export const reopenOrderlessStep = createStep(
  "reopen-orderless",
  async ({ attempt_id }: ReopenOrderlessInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const attempt = await checkout.retrievePaymentAttempt(attempt_id)
    const [orderless] = await findOrderless(container, [attempt])
    if (!orderless) return new StepResponse(undefined)
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    const ids = { attempt_id, order_id: attempt.order_id }
    reportFailure(logger, "order_gone", ids, GONE)
    await checkout.updatePaymentAttempts({
      ...{ id: attempt_id, status: "settling", order_id: null, settled_at: null },
    })
    return new StepResponse(undefined)
  }
)
