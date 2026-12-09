"use server"

import { AddressInput, CASH_ON_DELIVERY, RAZORPAY } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { z } from "zod"

import type { GuardCode } from "@/lib/action-state"
import { addressValuesOf, type AddressFieldName, type AddressValues } from "@/lib/addresses"
import { signInPath } from "@/lib/auth-return-path"
import { problemsHeading } from "@/lib/checkout"
import { readCheckout } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { clearCartId, readSessionToken } from "@/lib/medusa/cookies"
import { isUnauthorized } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { paymentSession, SESSION_FIELDS } from "@/lib/payment"
import { readCart } from "@/lib/data/bag"
import { askedClaim, toHandoff, type Handoff } from "@/lib/razorpay"
import { transferBag } from "@/lib/sign-in"

// What a press says when it can't go on, under the button.
const REFUSALS = {
  delivery: {
    code: "no_delivery",
    message: "We can't deliver this bag just now. Try again in a little while.",
  },
  order: {
    code: "order_failed",
    message: "We couldn't place your order, and you owe nothing. Try again in a little while.",
  },
  payment: {
    code: "payment_failed",
    message: "We couldn't start the payment just now. Try again in a moment.",
  },
  window: {
    code: "window_needed",
    message:
      "The payment window didn't open, so nothing is ordered. Try again, or choose cash on delivery.",
  },
} as const

type Refusal = (typeof REFUSALS)[keyof typeof REFUSALS]

/** What a press of Pay or Place order answers, when it doesn't open another page. */
export type PaymentState =
  | Readonly<{ ok: true; handoff: Handoff }>
  | Readonly<{
      ok: false
      code: Refusal["code"] | "invalid_address" | GuardCode
      message: string
      /** Each refused field's sentence. */
      errors?: Readonly<Partial<Record<AddressFieldName, string>>>
      /** Every field as it was typed, so the form shows it again. */
      fields: AddressValues
    }>
  | null

// The account's email is the account's, so the form neither shows it nor checks it.
const TypedAddress = AddressInput.omit({ email: true })

/** Ties a cart to the token's customer. Answers false when Medusa no longer accepts the token. */
async function claimCart(cartId: string, token: string): Promise<boolean> {
  try {
    await transferBag(cartId, token)
    return true
  } catch (error) {
    if (isUnauthorized(error)) return false
    throw error
  }
}

/** Says how the cart is delivered and paid. Answers Medusa's payment session, or null without one. */
async function openSession(cartId: string, option_id: string, provider_id: string) {
  const { cart, payment } = medusa().store
  // Medusa works the way to deliver's price out. The form sends neither.
  const fields = "id,payment_collection.id"
  const withMethod = await cart.addShippingMethod(cartId, { option_id }, { fields })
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

/**
 * Pay and Place order: the form on /checkout posts the mobile number and the delivery address.
 * Cash places the order, and paying online answers what Razorpay's window needs. A refused field
 * comes back with its sentence, and every refusal with every field as it was typed.
 */
export async function startPayment(
  _previous: PaymentState,
  formData: FormData
): Promise<PaymentState> {
  // The page asks for a sign-in, and a post can come without the page. So the function asks too.
  const token = await readSessionToken()
  if (!token) redirect(signInPath("/checkout"))
  const checkout = await readCheckout()
  if (!checkout) redirect(signInPath("/checkout"))

  const fields = addressValuesOf(formData)
  const refuse = (refusal: Refusal) => ({ ok: false, ...refusal, fields }) as const
  const parsed = TypedAddress.safeParse(fields)
  if (!parsed.success) {
    // Each field's first refusal, the sentence shown under it.
    const refused = Object.entries(z.flattenError(parsed.error).fieldErrors)
    const errors = Object.fromEntries(refused.map(([name, all]) => [name, all?.[0]]))
    const message = problemsHeading(refused.length)
    return { ok: false, code: "invalid_address", message, errors, fields }
  }

  // Another customer's cart keeps its owner and its address. This browser forgets it.
  if (checkout.isAnothers) {
    await clearCartId()
    redirect("/bag")
  }
  const { bag, customer } = checkout
  if (!bag || bag.count === 0) redirect("/bag")
  // Medusa names the way to deliver, and the store takes the one it offers.
  const delivery = await readDelivery()
  if (!delivery) return refuse(REFUSALS.delivery)
  if (!(await claimCart(bag.id, token))) redirect(signInPath("/checkout"))

  // Written whole, and twice: Medusa replaces an address, and the bill goes where the parcel goes.
  const { landmark, ...address } = parsed.data
  const written = { ...address, country_code: "in", metadata: { landmark } }
  const both = { shipping_address: written, billing_address: written }
  const query = { fields: ["id", ...SESSION_FIELDS].join(",") }
  const { cart } = await medusa().store.cart.update(bag.id, both, query)
  // An online payment that stands can be paid already. Then this press places the order.
  const standing = paymentSession(cart, RAZORPAY)
  if (standing) await complete(cart.id)

  if (formData.get("payment") === CASH_ON_DELIVERY) {
    if (await openSession(cart.id, delivery.id, CASH_ON_DELIVERY)) await complete(cart.id)
    return refuse(REFUSALS.order)
  }
  // A form posted before the page's script ran has no window to open.
  if (!(await headers()).has("next-action")) return refuse(REFUSALS.window)
  const session = standing ?? (await openSession(cart.id, delivery.id, RAZORPAY))
  const prefill = { name: customer.name, email: customer.email, contact: address.phone }
  const handoff = session && toHandoff(session.data, prefill)
  return handoff ? { ok: true, handoff } : refuse(REFUSALS.payment)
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
