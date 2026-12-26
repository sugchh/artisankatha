import { setTimeout as sleep } from "node:timers/promises"

import { attemptMaySettle, type PaymentProvider } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import {
  CHECKOUT_EVENTS,
  makingLockKey,
  settleableAt,
  type PaymentAttemptRow,
} from "../modules/checkout/attempt"
import {
  holdsSessionOf,
  readAttemptCart,
  readCartOrder,
  type CartOrder,
} from "../modules/checkout/cart"
import { findGatewayPayments } from "../modules/checkout/gateway"
import type CheckoutModuleService from "../modules/checkout/service"
import { settlePaymentAttemptWorkflow } from "../workflows/checkout/settle-payment-attempt"
import { now } from "./clock"
import { Refusal } from "./errors"
import { reportFailure } from "./report"

// Whether a bag is paid for already, before anybody asks its shopper to pay (ADR 0196). A browser that
// closed at the bank tells the store nothing, and Razorpay's own event can be late or lost, so the store
// asks Razorpay itself.

/** The one attempt that a bag's payment online would come from, and whether that payment is there. */
export type BagPayment = Readonly<{
  attempt: PaymentAttemptRow
  /** Whether Razorpay holds a payment for it, or "unread" while Razorpay can't be asked. */
  paid: boolean | "unread"
}>

/**
 * What is known of a bag's payment online, or null when it has none to look for: no attempt that a payment
 * can still settle, or none whose payment session the bag holds. A payment for a bag that has changed since
 * can't become its order, and goes back as it is found (ADR 0190). A bag that is an order already is the
 * start's to answer. Razorpay isn't asked about an attempt that is settling, since only a payment makes it
 * that. A read: it settles nothing.
 */
export async function readBagPayment(
  container: MedusaContainer,
  cart_id: string
): Promise<BagPayment | null> {
  const at = now()
  const attempts = await container
    .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    .listPaymentAttempts({ cart_id, provider: "razorpay" })
  const open = attempts.filter((attempt) => settleableAt(attempt, at))
  if (open.length === 0) return null
  const cart = await readAttemptCart(container.resolve(ContainerRegistrationKeys.QUERY), cart_id)
  if (cart.completed) return null
  const attempt = open.find((one) => holdsSessionOf(one, cart.payment_session_ids))
  if (!attempt) return null
  if (attempt.status === "settling") return { attempt, paid: true }
  const payments = await findGatewayPayments(attempt)
  return { attempt, paid: payments === "unavailable" ? "unread" : payments.length > 0 }
}

/** How long the read of a bag's order waits for whatever has the bag: as long as Medusa's cart writes do. */
const ORDER_READ_LOCKS = { timeout: 2, expire: 30 } as const

/**
 * The order that a bag became, or null, read while nobody is making one of it or undoing it (ADR 0167).
 * Medusa links the order to its bag before it takes the payment, and deletes it when that fails, so a read
 * beside the making could name an order that is gone a moment later. One that goes on for longer than the
 * wait throws, which the routes answer as 409.
 */
export async function readMadeOrder(
  container: MedusaContainer,
  cart_id: string
): Promise<CartOrder | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  return container
    .resolve(Modules.LOCKING)
    .execute(
      [cart_id, makingLockKey(cart_id)],
      () => readCartOrder(query, cart_id),
      ORDER_READ_LOCKS
    )
}

/**
 * How long the checkout waits, as it opens, for Razorpay to say whether its bag is paid for. Razorpay may
 * take longer, and the storefront's own wait is half a second more.
 */
const OPENING_PATIENCE_MS = 1_000

/**
 * The attempt whose payment is there as /checkout opens, so that nobody is asked for another, or null. It
 * settles nothing itself: it tells the store's own payment event, whose follow-up makes the order a moment
 * later. Null too while Razorpay can't be asked, or takes longer than the page may wait. The look then
 * goes on without the page, and tells the event what it finds.
 */
export async function findPaidBag(
  container: MedusaContainer,
  cart_id: string
): Promise<PaymentAttemptRow | null> {
  const look = async () => {
    const payment = await readBagPayment(container, cart_id)
    if (payment?.paid !== true) return null
    const { razorpay_order_id } = payment.attempt
    const name = CHECKOUT_EVENTS.razorpay_paid
    await container.resolve(Modules.EVENT_BUS).emit({ name, data: { razorpay_order_id } })
    return payment.attempt
  }
  return Promise.race([look(), sleep(OPENING_PATIENCE_MS, null, { ref: false })])
}

/**
 * What a press of Pay or Place order does before all else: it settles the payment that is there already,
 * and answers its attempt, with the order or while that can't be made yet. Null lets the press go on: nobody
 * has paid, or the payment is on its way back, since the bag isn't what it was for any more.
 *
 * While Razorpay can't be asked, Place order is refused, so that no cash order stands beside a payment, and
 * Pay goes on. It never takes the bag's lock itself: settle takes the attempt's first (lib/locks.ts).
 */
export async function settlePaidBag(
  container: MedusaContainer,
  cart_id: string,
  provider: PaymentProvider
): Promise<PaymentAttemptRow | null> {
  const payment = await readBagPayment(container, cart_id)
  if (payment?.paid === "unread" && provider === "cod") throw new Refusal("payment_unchecked")
  if (payment?.paid !== true) return null
  const attempt_id = payment.attempt.id
  try {
    const { result } = await settlePaymentAttemptWorkflow(container).run({
      input: { attempt_id, place_cod_order: true },
    })
    const { attempt } = result
    return attempt.order_id || attemptMaySettle(attempt) ? attempt : null
  } catch (error) {
    // The payment is there all the same, and the job settles it at its next visit.
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    reportFailure(logger, "settle_failed", { attempt_id }, error)
    return payment.attempt
  }
}
