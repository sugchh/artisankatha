import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { reportFailure } from "../../../lib/report"
import type { Query } from "../../../lib/warehouse"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import {
  settleableAt,
  type PaymentAttemptRow,
  type SettlePlan,
} from "../../../modules/checkout/attempt"
import {
  holdsSessionOf,
  readAttemptCart,
  readCartOrder,
  readOrderPayment,
  type AttemptCart,
  type CartOrder,
} from "../../../modules/checkout/cart"
import { contentHashOfCart } from "../../../modules/checkout/content-hash"
import { readGatewayMoney, type GatewayMoney } from "../../../modules/checkout/gateway"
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
// its pieces again before its order is made.
//
// A payment beside the one that makes the order, or made it, is told to the operator, who refunds it in
// Razorpay's dashboard (ADR 0169).
//
// A read, with the reads of Razorpay in it: nothing to undo.
export const decideSettleStep = createStep(
  "decide-settle",
  async (input: DecideSettleInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const attempt = await container
      .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
      .retrievePaymentAttempt(input.attempt_id)
    const at = now()
    if (!settleableAt(attempt, at)) return new StepResponse<SettlePlan>(as(attempt, "stored"))
    const order = await readCartOrder(query, attempt.cart_id)
    const facts: Facts = { attempt, at, order }
    return new StepResponse<SettlePlan>(
      attempt.provider === "cod"
        ? await decideCash(query, facts, input.place_cod_order)
        : await decideOnline(container, query, facts)
    )
  }
)

/** What the decision starts from: the attempt, the instant, and its cart's order. */
type Facts = Readonly<{
  attempt: PaymentAttemptRow
  at: Date
  order: CartOrder | null
}>

/** The plan of an attempt that settle leaves as it stands. */
const as = ({ id, provider }: PaymentAttemptRow, outcome: "stored" | "unpaid"): SettlePlan => ({
  attempt_id: id,
  provider,
  outcome,
})

const isLate = ({ attempt, at }: Facts) => new Date(attempt.expires_at).getTime() <= at.getTime()

/** Whether the bag is no longer what the attempt is for: another attempt took it over, or it changed. */
const movedOn = ({ attempt, order }: Facts, cart: AttemptCart) =>
  order !== null ||
  (attempt.status === "expired" && attempt.end_reason === "superseded") ||
  contentHashOfCart(cart, attempt.provider) !== attempt.content_hash

async function decideCash(query: Query, facts: Facts, place: boolean): Promise<SettlePlan> {
  const { attempt, order } = facts
  const base = { attempt_id: attempt.id, provider: attempt.provider }
  if (order?.attempt_id === attempt.id) {
    return { ...base, outcome: "order_exists", order_id: order.order_id }
  }
  if (!HOLDING_STATUSES.includes(attempt.status) || !place) return as(attempt, "unpaid")
  const cart = await readAttemptCart(query, attempt.cart_id)
  const sessions = cart.payment_session_ids
  // Cash moved no money, so an attempt whose session is gone is the completion's to refuse.
  if (movedOn(facts, cart) || (sessions.length > 0 && !holdsSessionOf(attempt, sessions))) {
    return { ...base, outcome: "unhonoured", reason: "attempt_superseded", payment_id: null }
  }
  return { ...base, outcome: "complete", cart, late: isLate(facts), payment_id: null }
}

async function decideOnline(
  container: MedusaContainer,
  query: Query,
  facts: Facts
): Promise<SettlePlan> {
  const { attempt, order } = facts
  const base = { attempt_id: attempt.id, provider: attempt.provider }
  const money = await readGatewayMoney(attempt)
  if (order?.attempt_id === attempt.id) {
    return decideOrdered(container, query, attempt, order.order_id, money)
  }
  if (money === "unavailable") return as(attempt, "unpaid")

  // The first payment pays for the attempt. Any other Razorpay holds for it (a UPI retry can
  // pay twice) is the operator's to refund in Razorpay's dashboard.
  const [paid] = money.paying
  if (!paid) return as(attempt, "unpaid")
  tell(container, attempt, money, paid.id)
  const cart = await readAttemptCart(query, attempt.cart_id)
  if (movedOn(facts, cart) || !holdsSessionOf(attempt, cart.payment_session_ids)) {
    return { ...base, outcome: "unhonoured", reason: "attempt_superseded", payment_id: paid.id }
  }
  return {
    ...base,
    outcome: "complete",
    cart,
    late: isLate(facts),
    payment_id: paid.id,
    authorized: !paid.captured,
  }
}

/** The cart is the attempt's own order already: whoever made it, no other payment is lost sight of. */
async function decideOrdered(
  container: MedusaContainer,
  query: Query,
  attempt: PaymentAttemptRow,
  order_id: string,
  money: GatewayMoney | "unavailable"
): Promise<SettlePlan> {
  const payment = await readOrderPayment(query, order_id, attempt.id)
  if (money !== "unavailable") {
    // A payment that Medusa cancelled and never took isn't the order's, such as one that Razorpay
    // captured by itself once the order was cancelled. With none recorded, the first made the order.
    const own =
      payment?.cancelled && !payment.captured
        ? null
        : (payment?.razorpay_payment_id ?? money.paying[0]?.id ?? null)
    tell(container, attempt, money, own)
  }
  return {
    attempt_id: attempt.id,
    provider: attempt.provider,
    outcome: "order_exists",
    order_id,
    ...(payment?.razorpay_payment_id && { payment_id: payment.razorpay_payment_id }),
  }
}

/** Tells the operator of the payments Razorpay holds for the attempt beside its own. */
function tell(
  container: MedusaContainer,
  { id: attempt_id }: PaymentAttemptRow,
  { paying }: GatewayMoney,
  own: string | null
): void {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const extra = paying.flatMap(({ id }) => (id === own ? [] : [id]))
  if (extra.length === 0) return
  reportFailure(
    logger,
    "razorpay_extra_payment",
    { attempt_id, payments: extra.join(", ") },
    "Razorpay took more than one payment: refund these in its dashboard"
  )
}
