import { claimsOf, customerIdOf } from "@/lib/account"
import { isAnothersCart } from "@/lib/checkout"
import { readCart } from "@/lib/data/bag"
import { bearer } from "@/lib/data/session"
import { clearCartId } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"

/** Ties a cart to a token's customer: Medusa's cart transfer. A cart already theirs stays so. */
export async function transferBag(cartId: string, token: string): Promise<void> {
  await medusa().store.cart.transferCart(cartId, { fields: "id" }, bearer({ token }))
}

/**
 * Moves the shopper's open bag, if any, to the customer who just signed in. Medusa moves any cart
 * it is asked to, so another customer's cart, left in a shared browser, keeps its owner and its
 * address: this browser forgets it, as the checkout does (ADR 0092).
 */
export async function moveBagToCustomer(token: string): Promise<void> {
  // Medusa answers the cart's owner when asked for `customer.id`, as the checkout asks.
  const cart = await readCart(["customer.id"])
  if (!cart) return
  // The token came from Medusa a moment ago, so its claims name the customer who signed in.
  const customerId = customerIdOf(claimsOf(token))
  if (!customerId || isAnothersCart(cart, customerId)) {
    await clearCartId()
    return
  }
  await transferBag(cart.id, token)
}
