import { CASH_ON_DELIVERY, readCartMeta } from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

import { deliveryAddressOf, requireDeliveryAddress } from "../../lib/addresses"
import { refuseCash } from "../../lib/cash"
import { now } from "../../lib/clock"
import { Refusal } from "../../lib/errors"
import { CHECKOUT_MODULE } from "../../modules/checkout"
import { attemptContentOf, holdsSessionOf } from "../../modules/checkout/cart"
import { contentHashOfCart } from "../../modules/checkout/content-hash"
import { isLiveHold } from "../../modules/checkout/holds"
import type CheckoutModuleService from "../../modules/checkout/service"

/** What this hook reads of a cart. */
type Cart = {
  id: string
  completed_at?: Date | string | null
  metadata?: Record<string, unknown> | null
  total: BigNumberInput
  items: {
    id: string
    variant_id?: string | null
    quantity: BigNumberInput
    requires_shipping: boolean
  }[]
  shipping_address?: Record<string, unknown> | null
  customer?: { has_account: boolean } | null
  payment_collection?: {
    payment_sessions?: { id: string; amount: BigNumberInput; provider_id: string }[]
  }
}

/**
 * Refuses a bag that holds a piece that needs no delivery: a piece with no shipping profile, whose
 * order has no parcel. Every piece gets the store's default profile (every-piece-ships.ts), so this
 * is the last line, for a piece taken off its profile some other way (ADR 0099).
 */
function refuseUndeliverable({ items }: Cart): void {
  if (items.some(({ requires_shipping }) => !requires_shipping)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This bag holds a piece that can't be delivered."
    )
  }
}

/**
 * Refuses an order whose cart names no live payment attempt of its own, with attempt_expired, and
 * one that is no longer what that attempt is for, with attempt_superseded (ADR 0137): its content,
 * shaped as the start shaped it and recomputed as the content hash, and the payment session it
 * would be completed with, which must be the attempt's own. Every way to an order meets it:
 * Razorpay's confirm, cash, Razorpay's webhook and Medusa's own complete route. Medusa runs this
 * hook again on a cart already completed, and that cart's order is made: nothing is left to guard.
 */
async function refuseWithoutLiveAttempt(cart: Cart, container: MedusaContainer): Promise<void> {
  if (cart.completed_at) return
  const meta = readCartMeta(cart.metadata)
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const [attempt] = meta
    ? await checkout.listPaymentAttempts({ id: meta.attempt_id }, { take: 1 })
    : []
  if (!attempt || attempt.cart_id !== cart.id || !isLiveHold(attempt, now())) {
    throw new Refusal("attempt_expired")
  }
  const sessions = cart.payment_collection?.payment_sessions ?? []
  const ownSession = holdsSessionOf(
    attempt,
    sessions.map(({ id }) => id)
  )
  const hash = contentHashOfCart(attemptContentOf(cart), attempt.provider)
  if (!ownSession || hash !== attempt.content_hash) throw new Refusal("attempt_superseded")
}

// Medusa runs this before it makes an order, and takes one handler for it, so the rules run in
// turn, the payment attempt's last. When a start of a payment fails, Medusa makes the session
// before it again, with the old amount. It doesn't compare that with the cart's total.
completeCartWorkflow.hooks.validate(async ({ cart }: { cart: Cart }, { container }) => {
  refuseUndeliverable(cart)
  requireDeliveryAddress(deliveryAddressOf(cart.shipping_address))
  const sessions = cart.payment_collection?.payment_sessions ?? []
  if (!sessions.every(({ amount }) => MathBN.eq(amount, cart.total))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This payment is for another total.")
  }
  const isCash = sessions.some(({ provider_id }) => provider_id === CASH_ON_DELIVERY)
  if (isCash) {
    // Medusa's own routes still take a cash session and a completion, so the store's route isn't
    // the only way in. A bag with no account behind it is refused here too, then the cash rule runs
    // again on the pieces' saved facts and the courier's answer for the PIN code (ADRs 0100 and
    // 0111).
    if (!cart.customer?.has_account) throw new Refusal("sign_in_required")
    await refuseCash(container, cart.id)
  }
  await refuseWithoutLiveAttempt(cart, container)
})
