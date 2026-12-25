import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

import { underCaptureLock } from "../../../lib/cod-capture"
import { causeOf } from "../../../lib/errors"
import { reportFailure } from "../../../lib/report"
import type { TakenResult } from "../../../modules/checkout/attempt"
import { readOrderPayment, type OnlinePayment } from "../../../modules/checkout/cart"

export type TakeOrderPaymentInput = Readonly<{ attempt_id: string; order_id: string }>

const stillToTake = (payment: OnlinePayment | null): payment is OnlinePayment =>
  payment !== null && !payment.captured && !payment.cancelled

// The money of an order that exists (ADR 0190). Settle captures a payment before it makes an order,
// but Medusa's own completion makes one with a payment that Razorpay only authorized, and nothing
// would take that money or hear that Razorpay took it. So the order's payment is captured here
// through Medusa's own capture workflow, which asks Razorpay how it stands, takes it if Razorpay
// didn't, and records it on the order. It runs under the lock that every record of an order's
// payment takes. An order that holds no payment of the attempt is half made, and not this step's.
//
// One that can't be taken is an answer, not an error, and the operator hears of it: the order stands,
// and its parcel would leave for nothing. Nothing to undo: money that was taken is the order's.
export const takeOrderPaymentStep = createStep(
  "take-order-payment",
  async ({ attempt_id, order_id }: TakeOrderPaymentInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const read = () => readOrderPayment(query, order_id, attempt_id)
    if (!stillToTake(await read())) return new StepResponse<TakenResult>({ ok: true })
    try {
      await underCaptureLock(container, order_id, undefined, async () => {
        const payment = await read()
        if (!stillToTake(payment)) return
        await capturePaymentWorkflow(container).run({ input: { payment_id: payment.id } })
      })
      return new StepResponse<TakenResult>({ ok: true })
    } catch (error) {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      reportFailure(logger, "payment_not_captured", { attempt_id, order_id }, error)
      return new StepResponse<TakenResult>({ ok: false, message: causeOf(error) })
    }
  }
)
