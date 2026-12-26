import { SETTLEABLE_STATUSES, type PaymentAttemptStatus } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { allForSale, readLinePrices } from "../../../lib/bag-prices"
import { now } from "../../../lib/clock"
import { reportFailure } from "../../../lib/report"
import { notToldYet } from "../../../lib/report-once"
import type { Query } from "../../../lib/warehouse"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import {
  ORDER_NOT_MADE,
  PAID_IN_CASH_INSTEAD,
  PAYMENT_UNMATCHED,
  deadlineAfterTry,
  firstDeadlineOf,
  ranOutUnpaid,
  settleableAt,
  type PaymentAttemptRow,
  type SettlePlan,
  type UnhonouredReason,
} from "../../../modules/checkout/attempt"
import {
  holdsSessionOf,
  isOrderCancelled,
  makingFailed,
  readAttemptCart,
  readCartOrder,
  readOrderPayment,
  type AttemptCart,
  type CartOrder,
} from "../../../modules/checkout/cart"
import { contentHashOfCart } from "../../../modules/checkout/content-hash"
import {
  readGatewayMoney,
  readPaidAt,
  readReturn,
  type GatewayMoney,
} from "../../../modules/checkout/gateway"
import { HOLDING_STATUSES, isLiveHold } from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type DecideSettleInput = Readonly<{
  attempt_id: string
  /** False for the job, which places no cash order: it only finds one that exists. */
  place_cod_order: boolean
  /**
   * Whether an attempt that can't settle any more is looked at too: once more by the job when its 72
   * hours are over, and whenever Razorpay says that its order was paid.
   */
  closed_too?: boolean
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
// none, since the bag was changed and put back (ADR 0190). Nor can one that was paid after its hold be,
// once its pieces cost more or the shop doesn't sell one of them any more (ADR 0194). A paid attempt
// whose deadline passed takes its pieces again before its order is made.
//
// No money stays where nobody looks (ADR 0190). `closed_too` looks at an attempt that is closed: it
// makes no order any more, so a payment found there goes back, and one beside its order, or of
// another amount, is told to the operator, who refunds it in Razorpay's dashboard. A payment that
// went back before it made an order ends its attempt with that refund.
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
    const open = settleableAt(attempt, at)
    if (!open && !input.closed_too) return new StepResponse<SettlePlan>(as(attempt, "stored"))
    const order = await readCartOrder(query, attempt.cart_id)
    const facts: Facts = { attempt, at, open, order }
    return new StepResponse<SettlePlan>(
      attempt.provider === "cod"
        ? await decideCash(query, facts, input.place_cod_order)
        : await decideOnline(container, query, facts)
    )
  }
)

/** What the decision starts from: the attempt, the instant, whether it may still settle, and its cart's order. */
type Facts = Readonly<{
  attempt: PaymentAttemptRow
  at: Date
  open: boolean
  order: CartOrder | null
}>

/** The plan of an attempt that settle leaves as it stands, or whose payment pays for nothing. */
const as = (
  { id, provider }: PaymentAttemptRow,
  outcome: "stored" | "unpaid" | "unread" | "placing" | "unmatched"
): SettlePlan => ({ attempt_id: id, provider, outcome })

const isLate = ({ attempt, at }: Facts) => new Date(attempt.expires_at).getTime() <= at.getTime()

/** Whether the bag is no longer what the attempt is for: another attempt took it over, or it changed. */
const movedOn = ({ attempt, order }: Facts, cart: AttemptCart) =>
  order !== null ||
  (attempt.status === "expired" && attempt.end_reason === "superseded") ||
  contentHashOfCart(cart, attempt.provider) !== attempt.content_hash

async function decideCash(query: Query, facts: Facts, place: boolean): Promise<SettlePlan> {
  const { attempt, open, order } = facts
  const base = { attempt_id: attempt.id, provider: attempt.provider }
  if (order?.attempt_id === attempt.id) {
    return { ...base, outcome: "order_exists", order_id: order.order_id }
  }
  if (!open || !HOLDING_STATUSES.includes(attempt.status) || !place) return as(attempt, "unpaid")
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
    return decideOrdered(container, query, facts, order.order_id, money)
  }
  if (money === "unavailable") return as(attempt, "unread")
  if (!(SETTLEABLE_STATUSES as readonly PaymentAttemptStatus[]).includes(attempt.status)) {
    // Its payment is on its way back, or arrived.
    await tell(container, attempt, money, attempt.razorpay_payment_id)
    return as(attempt, "stored")
  }

  // The first payment pays for the attempt. Any other Razorpay holds for it (a UPI retry can
  // pay twice) is the operator's to refund in Razorpay's dashboard.
  const [paid] = money.paying
  if (!paid) return decideUnpaid(container, query, facts, money)
  // Whether the cash order gets made says why this payment goes back, so it waits those moments.
  if (await isCashOrderUnderWay(container, facts)) return as(attempt, "placing")
  await tell(container, attempt, money, paid.id)
  const cart = await readAttemptCart(query, attempt.cart_id)
  const reason =
    (await whyNotHonoured(container, facts, cart)) ??
    (await whyNotToday(container, facts, cart, paid.id))
  const lapsed = ranOutUnpaid(attempt, facts.at)
  if (reason) return { ...base, outcome: "unhonoured", reason, payment_id: paid.id, lapsed }
  return {
    ...base,
    outcome: "complete",
    lapsed,
    cart,
    late: isLate(facts),
    payment_id: paid.id,
    authorized: !paid.captured,
    deadline_after: deadlineAfterTry(attempt, facts.at),
  }
}

/** The cart is the attempt's own order already: whoever made it, no other payment is lost sight of. */
async function decideOrdered(
  container: MedusaContainer,
  query: Query,
  { attempt, open }: Facts,
  order_id: string,
  money: GatewayMoney | "unavailable"
): Promise<SettlePlan> {
  const settled = attempt.status === "converted"
  // A look at an attempt that is converted is for the other payments alone, so it has to be repeated.
  if (money === "unavailable" && settled) return as(attempt, "unread")
  const payment = await readOrderPayment(query, order_id, attempt.id)
  if (money !== "unavailable") {
    // A payment that Medusa cancelled and never took isn't the order's, such as one that Razorpay
    // captured by itself once the order was cancelled. With none recorded, the first made the order. An
    // order that was cancelled before then gave nothing back, and nothing on it says so.
    const unrecorded = !payment && (await isOrderCancelled(query, order_id))
    const own =
      unrecorded || (payment?.cancelled && !payment.captured)
        ? null
        : (payment?.razorpay_payment_id ?? money.paying[0]?.id ?? null)
    const why = unrecorded
      ? "Razorpay took a payment for an order that was cancelled before it was recorded: refund it in its dashboard"
      : undefined
    await tell(container, attempt, money, own, why)
  }
  return {
    attempt_id: attempt.id,
    provider: attempt.provider,
    outcome: "order_exists",
    order_id,
    ...(payment?.razorpay_payment_id && { payment_id: payment.razorpay_payment_id }),
    ...(settled && { settled }),
    ...(!open && { last: true }),
  }
}

/** Nothing pays for the attempt: its payment went back, or one of another amount came, or none did. */
async function decideUnpaid(
  container: MedusaContainer,
  query: Query,
  facts: Facts,
  money: GatewayMoney
): Promise<SettlePlan> {
  const { attempt, open } = facts
  const [returned] = money.returned
  const refund = returned ? await readReturn(attempt, returned) : null
  if (refund === "unavailable") return as(attempt, "unread")
  if (returned && refund) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    const why = "No order was made, and the payment went back"
    reportFailure(logger, "settle_failed", { attempt_id: attempt.id }, why)
    const cart = await readAttemptCart(query, attempt.cart_id)
    const reason = movedOn(facts, cart) ? await whyMovedOn(container, facts, cart) : ORDER_NOT_MADE
    const lapsed = ranOutUnpaid(attempt, facts.at)
    const { id: attempt_id, provider } = attempt
    const base = { attempt_id, provider, lapsed }
    return { ...base, outcome: "given_back", reason, payment_id: returned, refund }
  }
  if (money.unmatched.length === 0) return as(attempt, "unpaid")
  // Told once while the attempt is open, and again when it closes, since nobody comes back then.
  if (!open || attempt.last_error !== PAYMENT_UNMATCHED) {
    await tell(container, attempt, money, null)
  }
  return as(attempt, "unmatched")
}

/**
 * Why a bag isn't what the attempt is for any more: it became a cash order (ADR 0205); the making of its
 * order failed, and the shopper went on from there; the store brought it to today's prices; or else they
 * changed it while they paid, or pressed Pay again. Only the last counts against them (ADR 0195).
 */
async function whyMovedOn(
  container: MedusaContainer,
  facts: Facts,
  cart: AttemptCart
): Promise<UnhonouredReason> {
  if (await isCashOrder(container, facts.order)) return PAID_IN_CASH_INSTEAD
  if (isBroughtToDate(facts, cart)) return ORDER_NOT_MADE
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const failed = await makingFailed(query, cart, facts.attempt.id)
  return failed ? ORDER_NOT_MADE : "attempt_superseded"
}

/** Whether the bag became an order that is paid for in cash: one that a cash attempt made. */
async function isCashOrder(container: MedusaContainer, order: CartOrder | null): Promise<boolean> {
  if (!order?.attempt_id) return false
  const [made] = await container
    .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    .listPaymentAttempts({ id: order.attempt_id }, { select: ["id", "provider"] })
  return made?.provider === "cod"
}

/** Whether Place order was pressed for the bag and holds its pieces, and no order is made of it yet. */
async function isCashOrderUnderWay(
  container: MedusaContainer,
  { attempt: { cart_id }, at, order }: Facts
): Promise<boolean> {
  if (order) return false
  const placing = await container
    .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    .listPaymentAttempts({ cart_id, provider: "cod", status: [...HOLDING_STATUSES] })
  return placing.some((one) => isLiveHold(one, at))
}

/**
 * Whether a bag is what the attempt is for in everything but what it comes to, since a press after the
 * hold brought it to today's prices and promotions, and was refused with the new total, or the bag's page
 * did as it opened (ADR 0194). While
 * a hold runs the store changes nothing of its bag, so another total is the shopper's doing then.
 */
function isBroughtToDate({ attempt, order, at }: Facts, cart: AttemptCart): boolean {
  const { provider, content_hash, amount_paise, payment_session_id } = attempt
  const isAnothers =
    order !== null ||
    attempt.end_reason === "superseded" ||
    cart.payment_session_ids.some((id) => id !== payment_session_id)
  return (
    !isAnothers &&
    ranOutUnpaid(attempt, at) &&
    cart.amount_paise !== amount_paise &&
    contentHashOfCart({ ...cart, amount_paise }, provider) === content_hash
  )
}

/** Why the store can't make an order of a paid attempt, or null when it can. */
async function whyNotHonoured(
  container: MedusaContainer,
  facts: Facts,
  cart: AttemptCart
): Promise<UnhonouredReason | null> {
  const { attempt, open } = facts
  if (movedOn(facts, cart) || !holdsSessionOf(attempt, cart.payment_session_ids)) {
    return whyMovedOn(container, facts, cart)
  }
  return open ? null : ORDER_NOT_MADE
}

/**
 * Why a payment for a bag that is as it was can't become an order all the same, or null when it can (ADR
 * 0194). The hold keeps its pieces and their prices for a shopper who paid before it was over, by the
 * deadline that the attempt was made with, whatever the operator changed since. A payment made after it
 * gets what the shop offers today: no piece that the shop doesn't sell any more, and no order at a
 * price that is gone, so none for less than its pieces cost now. Of a piece that was deleted Medusa can
 * make no order, whenever it was paid.
 */
async function whyNotToday(
  container: MedusaContainer,
  { attempt, at }: Facts,
  cart: AttemptCart,
  paymentId: string
): Promise<UnhonouredReason | null> {
  if (cart.has_deleted_piece) return "insufficient_inventory"
  const deadline = firstDeadlineOf(attempt)
  if (at <= deadline || (await readPaidAt(paymentId)) <= deadline) return null
  const prices = await readLinePrices(container, cart.id)
  if (!allForSale(prices)) return "insufficient_inventory"
  const dearerBy = prices.reduce(
    (sum, { quantity, held, today }) => sum + quantity * (today - held),
    0
  )
  return dearerBy > 0 ? ORDER_NOT_MADE : null
}

const REFUND_THESE =
  "Razorpay took more than one payment: refund these in its dashboard, since nothing in the store does"

/** Razorpay captures and refunds no second payment of an order that is paid (seen, 23 December 2026). */
const ONLY_HELD =
  "Razorpay only holds these and hasn't taken their money: they go back by themselves within days, so don't capture them"

/**
 * Tells the operator of the payments Razorpay holds for the attempt that pay for no order, each once a
 * day. One that it took is the operator's to refund. One that it only holds goes back by itself.
 */
async function tell(
  container: MedusaContainer,
  { id: attempt_id }: PaymentAttemptRow,
  { paying, unmatched }: GatewayMoney,
  own: string | null,
  why = REFUND_THESE
): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const extra = paying.filter(({ id }) => id !== own)
  for (const taken of [true, false]) {
    const untold: string[] = []
    for (const { id, captured } of extra) {
      const what = `extra-payment:${attempt_id}:${id}:${captured ? "taken" : "held"}`
      if (captured === taken && (await notToldYet(what))) untold.push(id)
    }
    if (untold.length === 0) continue
    const ids = { attempt_id, payments: untold.join(", ") }
    reportFailure(logger, "razorpay_extra_payment", ids, taken ? why : ONLY_HELD)
  }
  if (unmatched.length > 0) {
    reportFailure(
      logger,
      "razorpay_unmatched_payment",
      { attempt_id, payments: unmatched.join(", ") },
      "Razorpay holds a payment of another amount than the attempt's: no order comes of it"
    )
  }
}
