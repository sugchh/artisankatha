import { AddressBody, CASH_ON_DELIVERY } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

import { refuseCash } from "../../lib/cash"
import { Refusal } from "../../lib/errors"

/** What this hook reads of a cart. */
type Cart = {
  id: string
  total: BigNumberInput
  items: { requires_shipping: boolean }[]
  shipping_address?: Record<string, unknown> | null
  customer?: { has_account: boolean } | null
  payment_collection?: { payment_sessions?: { amount: BigNumberInput; provider_id: string }[] }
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
 * Refuses a bag whose delivery address isn't one the checkout writes. Medusa writes a new cart's
 * address with its region's country alone, and copies the address to the order as it is, so a
 * request that skips the checkout could order a parcel with no name, street or number (ADR 0099).
 */
function refuseUnaddressed({ shipping_address }: Cart): void {
  // The fields the checkout writes, out of all that Medusa keeps on an address.
  const written = Object.keys(AddressBody.shape).map((key) => [key, shipping_address?.[key]])
  if (!AddressBody.safeParse(Object.fromEntries(written)).success) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This bag needs a complete delivery address."
    )
  }
}

// Medusa runs this before it makes an order, and takes one handler for it, so the rules run in
// turn. When a start of a payment fails, Medusa makes the session before it again, with the old
// amount. It doesn't compare that with the cart's total.
completeCartWorkflow.hooks.validate(async ({ cart }: { cart: Cart }, { container }) => {
  refuseUndeliverable(cart)
  refuseUnaddressed(cart)
  const sessions = cart.payment_collection?.payment_sessions ?? []
  if (!sessions.every(({ amount }) => MathBN.eq(amount, cart.total))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This payment is for another total.")
  }
  const isCash = sessions.some(({ provider_id }) => provider_id === CASH_ON_DELIVERY)
  if (!isCash) return
  // Medusa's own routes still take a cash session and a completion, so the store's route isn't the
  // only way in. A bag with no account behind it is refused here too, then the cash rule runs again
  // on the pieces' saved facts (ADRs 0100 and 0111).
  if (!cart.customer?.has_account) throw new Refusal("sign_in_required")
  await refuseCash(container, cart.id)
})
