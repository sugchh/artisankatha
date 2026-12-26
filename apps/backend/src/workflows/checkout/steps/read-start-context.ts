import { isPayable, readCartMeta, type PaymentProvider } from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { requireDeliveryAddress } from "../../../lib/addresses"
import { now } from "../../../lib/clock"
import { Refusal } from "../../../lib/errors"
import { mailboxKey } from "../../../lib/mailbox"
import { refuseWhilePaused } from "../../../lib/ordering"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"
import {
  holdsSessionOf,
  readAttemptCart,
  readCartOrder,
  type AttemptCart,
} from "../../../modules/checkout/cart"
import { contentHashOfCart } from "../../../modules/checkout/content-hash"
import { isLiveHold } from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"
import { razorpayAccount } from "../../../modules/razorpay/account"

export type ReadStartContextInput = Readonly<{
  cart_id: string
  provider: PaymentProvider
  /** The total the checkout page showed, in paise. */
  total_paise: number
}>

/**
 * What the start goes on with: an attempt answered as it stands, or a new attempt to hold for.
 * The answered one is the cart's live attempt for the same contents, whose deadline never moves and
 * whose payment session the cart still holds, or, once the cart is an order (`ordered`), the attempt
 * that order names.
 */
export type StartContext =
  | Readonly<{ kind: "reuse"; attempt: PaymentAttemptRow; ordered: boolean }>
  | Readonly<{
      kind: "new"
      /** The account that holds the bag. */
      customer_id: string
      /** The mailbox of that account's email, hashed (ADR 0210). */
      mailbox: string
      /** The pieces in the bag, and the mobile number of its delivery address (ADR 0195). */
      pieces: number
      phone: string
      payment_collection_id: string | null
      /**
       * The cart's other active attempts, which a new start ends: `lapsed` when only the deadline
       * passed, `superseded` when the contents changed, or changed and were put back.
       */
      supersede: { id: string; end_reason: "superseded" | "lapsed" }[]
    }>

/**
 * The attempt that a press is answered with: the cart's live one for the same contents, while the cart
 * still holds its payment session. Its shopper is paying already.
 */
export function findLiveAttempt<
  T extends Parameters<typeof isLiveHold>[0] &
    Parameters<typeof holdsSessionOf>[0] &
    Readonly<{ content_hash: string }>,
>(active: readonly T[], cart: AttemptCart, provider: PaymentProvider, at: Date): T | undefined {
  const content_hash = contentHashOfCart(cart, provider)
  return active.find(
    (attempt) =>
      attempt.content_hash === content_hash &&
      isLiveHold(attempt, at) &&
      holdsSessionOf(attempt, cart.payment_session_ids)
  )
}

// What the start of a payment decides from (ADR 0137), read under the cart's lock. A cart that is already
// an order answers with the attempt its order names, before anything is refused, so a second press, or a
// press that waited for the lock behind its twin, gets the order and never a refusal, while ordering is
// paused too (ADR 0196). Then it refuses in turn: ordering paused (ADR 0126); paying online on a backend
// without Razorpay's keys; a bag no account holds, which the route's own rule should already have refused
// (ADR 0100); an empty bag; a bag without the address the checkout writes (ADR 0099) or without its
// delivery; a total that moved since the page showed it; a bag that nothing is left to pay of (ADR 0194).
// A live attempt whose payment session is gone can't become an order, so it is never answered: the
// shopper would pay for nothing (ADR 0190). A read: nothing to undo.
export const readStartContextStep = createStep(
  "read-start-context",
  async ({ cart_id, provider, total_paise }: ReadStartContextInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)

    const cart = await readAttemptCart(query, cart_id)
    if (cart.completed) {
      const order = await readCartOrder(query, cart_id)
      const attemptId = readCartMeta(cart.metadata)?.attempt_id
      const [made] =
        attemptId && order?.attempt_id === attemptId
          ? await checkout.listPaymentAttempts({ id: attemptId, cart_id })
          : []
      if (!made) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Cart ${cart_id} is already completed`
        )
      }
      return new StepResponse<StartContext>({ kind: "reuse", attempt: made, ordered: true })
    }
    await refuseWhilePaused(query)
    if (provider === "razorpay" && !razorpayAccount()) throw new Refusal("store_not_configured")
    const { customer_id, account_email } = cart
    if (!customer_id || !account_email) throw new Refusal("sign_in_required")
    if (cart.lines.length === 0) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bag is empty.")
    }
    const { phone } = requireDeliveryAddress(cart.address)
    if (!cart.has_shipping_method) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bag needs Standard delivery.")
    }
    if (cart.amount_paise !== total_paise) throw new Refusal("total_changed")
    if (!isPayable(cart.amount_paise)) throw new Refusal("nothing_to_pay")

    const content_hash = contentHashOfCart(cart, provider)
    const at = now()
    const active = await checkout.listPaymentAttempts({ cart_id, status: "active" })
    const reuse = findLiveAttempt(active, cart, provider, at)
    if (reuse) {
      return new StepResponse<StartContext>({ kind: "reuse", attempt: reuse, ordered: false })
    }
    return new StepResponse<StartContext>({
      kind: "new",
      customer_id,
      mailbox: mailboxKey(account_email),
      pieces: cart.lines.reduce((sum, { quantity }) => sum + quantity, 0),
      phone,
      payment_collection_id: cart.payment_collection_id,
      supersede: active.map((attempt) => ({
        id: attempt.id,
        end_reason:
          attempt.content_hash === content_hash && !isLiveHold(attempt, at)
            ? "lapsed"
            : "superseded",
      })),
    })
  }
)
