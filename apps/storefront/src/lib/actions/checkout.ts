"use server"

import { CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"

import { askedAddress } from "@/lib/address"
import { readCheckout } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { clearCartId, readSessionToken } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"
import { paymentSession, SESSION_FIELDS } from "@/lib/payment"
import { readCart } from "@/lib/data/bag"
import { askedClaim, toHandoff, type Handoff } from "@/lib/razorpay"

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

/** Saves the form's delivery address on the signed-in shopper's cart, and answers the cart. */
async function saveAddress(formData: FormData) {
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
  const { bag, customer } = checkout
  if (!bag || bag.count === 0) redirect("/bag")
  if (!(await claimCart(bag.id, token))) redirect("/login")

  // Written whole, and twice: Medusa replaces an address, and the bill goes where the parcel goes.
  const both = { shipping_address: address, billing_address: address }
  const fields = ["id", ...SESSION_FIELDS].join(",")
  const { cart } = await medusa().store.cart.update(bag.id, both, { fields })
  return { cart, prefill: { name: customer.name, email: customer.email, contact: address.phone } }
}

/** Says how the cart is delivered and paid. Answers Medusa's payment session, or null without one. */
async function openSession(cartId: string, provider_id: string) {
  const { cart, payment } = medusa().store
  // Medusa names the way to deliver and works its price out. The form sends neither.
  const delivery = await readDelivery()
  if (!delivery) redirect("/checkout?error=delivery")
  const method = { option_id: delivery.id }
  const fields = "id,payment_collection.id"
  const withMethod = await cart.addShippingMethod(cartId, method, { fields })
  try {
    // A payment session says how the shopper pays. Its amount is the cart's total, from Medusa.
    const opened = await payment.initiatePaymentSession(withMethod.cart, { provider_id })
    const sessions = opened.payment_collection.payment_sessions
    return sessions?.find((session) => session.provider_id === provider_id) ?? null
  } catch (error) {
    // The provider didn't answer, so there is nothing to pay yet.
    if (error instanceof FetchError) return null
    throw error
  }
}

/** Asks Medusa for the order, and opens its page. Comes back when Medusa makes none. */
async function complete(cartId: string): Promise<void> {
  try {
    // Medusa turns a cart into an order once. A second press gets the same order.
    const placed = await medusa().store.cart.complete(cartId, { fields: "id" })
    if (placed.type !== "order") return
    // The bag is an order now, so this browser forgets the cart.
    await clearCartId()
    redirect(`/order/confirmed/${placed.order.id}`)
  } catch (error) {
    // Medusa refused, so there is no order. After any other error nobody knows, and it goes on.
    if (error instanceof FetchError && error.status === 400) return
    throw error
  }
}

/** Place order: the form on /checkout posts a delivery address, and the shopper pays in cash. */
export async function placeOrder(formData: FormData): Promise<void> {
  const { cart } = await saveAddress(formData)
  // Paying online needs the window. A browser that can't open it posts the form to here.
  if (formData.get("payment") !== CASH_ON_DELIVERY) redirect("/checkout?error=window")
  // An online payment that stands can be paid already. Then nothing is due at the door.
  if (paymentSession(cart, RAZORPAY)) await complete(cart.id)
  if (await openSession(cart.id, CASH_ON_DELIVERY)) await complete(cart.id)
  redirect("/checkout?error=order")
}

/** Pay: saves the address and starts an online payment. Answers what Razorpay's window needs. */
export async function startPayment(formData: FormData): Promise<Handoff | null> {
  const { cart, prefill } = await saveAddress(formData)
  // A session that stands is for this total. If it's paid already, this press places the order.
  const standing = paymentSession(cart, RAZORPAY)
  if (standing) await complete(cart.id)
  const session = standing ?? (await openSession(cart.id, RAZORPAY))
  return session && toHandoff(session.data, prefill)
}

/** After the window: hands Medusa the claim and asks for the order. Comes back when there is none. */
export async function finishPayment(sent: unknown): Promise<"changed" | "unconfirmed"> {
  const claim = askedClaim(sent)
  if (!claim) return "unconfirmed"
  const cart = await readCart(SESSION_FIELDS)
  const session = cart && paymentSession(cart, RAZORPAY)
  // Medusa drops the session when the bag changes, so this payment is for another total.
  if (!session) return "changed"

  // Razorpay signed the claim. Medusa's provider checks that, and asks Razorpay for the payment.
  const { payment } = medusa().store
  await payment.updatePaymentSession(session.collectionId, session.id, { client_data: claim })
  await complete(cart.id)
  return "unconfirmed"
}
