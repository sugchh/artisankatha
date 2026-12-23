import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { reportFailure } from "../../../lib/report"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import { settleableAt, type SettlePlan } from "../../../modules/checkout/attempt"
import { holdsSessionOf, readAttemptCart, readCartOrder } from "../../../modules/checkout/cart"
import { contentHashOfCart } from "../../../modules/checkout/content-hash"
import { findGatewayPayments } from "../../../modules/checkout/gateway"
import { HOLDING_STATUSES } from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type DecideSettleInput = Readonly<{
  attempt_id: string
  /** False for the job, which places no cash order: it only finds one that exists. */
  place_cod_order: boolean
}>

// Settle's decision (ADR 0137), taken under the attempt's lock and the cart's. An attempt that
// can't settle any more answers as it stands: converted, waiting for its refund, given up, or past
// its settle window (`settleableAt`, the job's rule too). A cart whose order is this attempt's (the
// webhook got there first) converts the attempt to it. An online payment is paid once Razorpay
// holds a payment of the attempt's amount and currency on its order; while Razorpay can't be read
// or nothing is paid, the attempt stays as it is. A cash attempt is paid when it is placed, so one
// still holding is placed now and one no longer holding is left. The job places none (ADR 0138):
// a cash attempt still holding when it comes is a placement that stopped, which it gives up. A
// paid attempt can't be honoured when the cart's order is another attempt's, when a new start
// replaced it, when the cart's contents are no longer what it paid for, or when the cart wouldn't be
// completed with the attempt's own payment session: it holds another, such as a newer start's, or
// none, since the bag was changed and put back (ADR 0169). A paid attempt whose deadline passed takes
// its pieces again before its order is made. A read, with the one read of Razorpay in it: nothing to
// undo.
export const decideSettleStep = createStep(
  "decide-settle",
  async ({ attempt_id, place_cod_order }: DecideSettleInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const attempt = await checkout.retrievePaymentAttempt(attempt_id)
    const base = { attempt_id, provider: attempt.provider }
    const at = now()

    if (!settleableAt(attempt, at)) {
      return new StepResponse<SettlePlan>({ ...base, outcome: "stored" })
    }

    const order = await readCartOrder(query, attempt.cart_id)
    if (order?.attempt_id === attempt_id) {
      return new StepResponse<SettlePlan>({
        ...base,
        outcome: "order_exists",
        order_id: order.order_id,
      })
    }

    let paymentId: string | null = null
    if (attempt.provider === "cod") {
      if (!HOLDING_STATUSES.includes(attempt.status) || !place_cod_order) {
        return new StepResponse<SettlePlan>({ ...base, outcome: "unpaid" })
      }
    } else {
      const payments = await findGatewayPayments(attempt)
      if (payments === "unavailable") {
        return new StepResponse<SettlePlan>({ ...base, outcome: "unpaid" })
      }
      // The first payment pays for the attempt. Any other Razorpay holds for it (a UPI retry can
      // pay twice) is the operator's to refund in Razorpay's dashboard.
      const [paid, ...extra] = payments
      if (!paid) return new StepResponse<SettlePlan>({ ...base, outcome: "unpaid" })
      if (extra.length > 0) {
        reportFailure(
          container.resolve(ContainerRegistrationKeys.LOGGER),
          "razorpay_extra_payment",
          { attempt_id, payments: extra.join(", ") },
          "Razorpay took more than one payment: refund these in its dashboard"
        )
      }
      paymentId = paid
    }

    const unhonoured = (): StepResponse<SettlePlan> =>
      new StepResponse<SettlePlan>({
        ...base,
        outcome: "unhonoured",
        reason: "attempt_superseded",
        payment_id: paymentId,
      })
    if (order || (attempt.status === "expired" && attempt.end_reason === "superseded")) {
      return unhonoured()
    }
    const cart = await readAttemptCart(query, attempt.cart_id)
    // Cash moved no money, so a cash attempt whose session is gone is the completion's to refuse.
    const noSession = cart.payment_session_ids.length === 0
    const ownSession =
      holdsSessionOf(attempt, cart.payment_session_ids) || (noSession && attempt.provider === "cod")
    if (!ownSession || contentHashOfCart(cart, attempt.provider) !== attempt.content_hash) {
      return unhonoured()
    }
    return new StepResponse<SettlePlan>({
      ...base,
      outcome: "complete",
      cart,
      late: new Date(attempt.expires_at).getTime() <= at.getTime(),
      payment_id: paymentId,
    })
  }
)
