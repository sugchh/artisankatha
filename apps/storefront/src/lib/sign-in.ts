import { claimsOf, customerIdOf } from "@/lib/account"
import { readCart } from "@/lib/data/bag"
import { bearer } from "@/lib/data/session"
import { clearCartId } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"
import { finishRegistration } from "@/lib/register"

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

// Google sign-in with Medusa, on the server (ADR 0134). Medusa starts the sign-in and keeps its
// state; Google sends its code back to the storefront's callback, which hands it to Medusa, which
// checks it with Google. A first sign-in's token names no customer yet: the backend makes the
// account, or joins it to the password account of its email, and Medusa's refresh trades the token
// for one that names the customer.

/** Google's address with Medusa's state in it, for /login/google to send the shopper to. */
export async function startGoogleSignIn(): Promise<URL> {
  const answer = await medusa().auth.login("customer", "google", {})
  if (typeof answer !== "object" || !("location" in answer)) {
    throw new Error("google_sign_in_started_without_location")
  }
  return new URL(answer.location)
}

/** Finishes a sign-in with Google's code and state: the session's token, the account made first. */
export async function finishGoogleSignIn(code: string, state: string): Promise<string> {
  const token = await medusa().auth.callback("customer", "google", { code, state })
  if (typeof token !== "string") throw new Error("google_sign_in_answered_without_token")
  return customerIdOf(claimsOf(token)) ? token : finishRegistration(token)
}
