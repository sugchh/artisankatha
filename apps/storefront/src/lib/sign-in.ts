import { readCart } from "@/lib/data/bag"
import { bearer } from "@/lib/data/session"
import { clearCartId } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"

/** Ties a cart to a token's customer: Medusa's cart transfer. A cart already theirs stays so. */
export async function transferBag(cartId: string, token: string): Promise<void> {
  await medusa().store.cart.transferCart(cartId, { fields: "id" }, bearer({ token }))
}

/**
 * Moves the shopper's open bag, if any, to the customer who just signed in. The bag is read with
 * the new token, so Medusa answers it only when it is nobody's or already theirs (ADR 0098).
 * Another customer's cart, left in a shared browser, keeps its owner and its address, and this
 * browser forgets it (ADR 0092).
 */
export async function moveBagToCustomer(token: string): Promise<void> {
  // The session cookie is written after this, so the read carries the token that just came back.
  const cart = await readCart([], bearer({ token }))
  if (cart) await transferBag(cart.id, token)
  else await clearCartId()
}
