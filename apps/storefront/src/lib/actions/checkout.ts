"use server"

import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { askedAddress } from "@/lib/address"
import { readCheckout } from "@/lib/data/checkout"
import { clearCartId, readSessionToken } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"

/** Ties a cart to the token's customer. Answers false when Medusa no longer accepts the token. */
async function claimCart(cartId: string, token: string): Promise<boolean> {
  try {
    // Medusa's cart transfer. A cart that is this customer's already stays as it is.
    const bearer = { authorization: `Bearer ${token}` }
    await medusa().store.cart.transferCart(cartId, { fields: "id" }, bearer)
    return true
  } catch (error) {
    if (error instanceof FetchError && error.status === 401) return false
    throw error
  }
}

/** Deliver to this address: the form on /checkout posts a shopper's delivery address. */
export async function saveAddress(formData: FormData): Promise<void> {
  // The page asks for a sign-in, and a post can come without the page. So the function asks too.
  const token = await readSessionToken()
  if (!token) redirect("/login")

  const address = askedAddress(formData)
  if (!address) redirect("/checkout?error=address")

  const checkout = await readCheckout()
  if (!checkout) redirect("/login")
  // Another customer's cart keeps its owner and its address. This browser forgets it.
  if (checkout.isAnothers) {
    await clearCartId()
    redirect("/bag")
  }
  const { bag } = checkout
  if (!bag || bag.count === 0) redirect("/bag")
  if (!(await claimCart(bag.id, token))) redirect("/login")

  // Written whole, and twice: Medusa replaces an address, and the bill goes where the parcel goes.
  const both = { shipping_address: address, billing_address: address }
  await medusa().store.cart.update(bag.id, both, { fields: "id" })
  redirect("/checkout?saved=1")
}
