"use server"

import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { askedAddress } from "@/lib/address"
import { readCheckout, readDelivery } from "@/lib/data/checkout"
import { clearCartId, readSessionToken } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"
import { CASH_ON_DELIVERY } from "@/lib/payment"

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

/** Saves the form's delivery address on the signed-in shopper's cart, and answers the cart's id. */
async function saveAddress(formData: FormData): Promise<string> {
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
  return bag.id
}

/** Place order: the form on /checkout posts a delivery address, and the shopper pays in cash. */
export async function placeOrder(formData: FormData): Promise<void> {
  const cartId = await saveAddress(formData)
  const { cart, payment } = medusa().store

  // Medusa names the way to deliver and works its price out. The form sends neither.
  const delivery = await readDelivery()
  if (!delivery) redirect("/checkout?error=delivery")
  const method = { option_id: delivery.id }
  const fields = "id,payment_collection.id"
  const withMethod = await cart.addShippingMethod(cartId, method, { fields })

  // A payment session says how the shopper pays. Its amount is the cart's total, from Medusa.
  await payment.initiatePaymentSession(withMethod.cart, { provider_id: CASH_ON_DELIVERY })

  // Medusa turns a cart into an order once. A second press gets the same order.
  const placed = await cart.complete(cartId, { fields: "id" })
  if (placed.type !== "order") redirect("/checkout?error=order")

  // The bag is an order now, so this browser forgets the cart.
  await clearCartId()
  redirect(`/order/confirmed/${placed.order.id}`)
}
