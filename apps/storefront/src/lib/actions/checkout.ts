"use server"

import {
  RAZORPAY,
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
  isIndianPin,
  toPaise,
  type ErrorCode,
  type Paise,
  type PaymentAttemptAnswer,
  type PaymentAttemptBody,
} from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { refresh } from "next/cache"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { z } from "zod"

import { field } from "@/lib/account"
import type { GuardCode } from "@/lib/action-state"
import {
  addressBody,
  addressValuesOf,
  savedAddressBody,
  type AddressFieldName,
  type AddressValues,
  type DeliveryAddress,
} from "@/lib/addresses"
import { signInPath } from "@/lib/auth-return-path"
import {
  TypedAddress,
  checkoutChoice,
  chooseAddress,
  lookupAnswer,
  paymentModeOf,
  problemsHeading,
  shownTotal,
  totalChanged,
  type AddressChoice,
  type DeliveryLookupAnswer,
} from "@/lib/checkout"
import { readCheckout } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { readPauseAtPress } from "@/lib/data/storefront"
import { notServed } from "@/lib/delivery-check"
import {
  invalidPin,
  pinLookupFailure,
  readPincode,
  type PinLookupFailure,
} from "@/lib/data/pincode"
import { clearCartId, readSessionToken } from "@/lib/medusa/cookies"
import {
  clientIpHeaders,
  isRateLimited,
  isUnauthorized,
  refusalCode,
  storePath,
} from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { paymentSession, SESSION_FIELDS } from "@/lib/payment"
import { readBag, readStoredCart, type CartPath } from "@/lib/data/bag"
import { bearer, type Bearer } from "@/lib/data/session"
import { askedClaim, toHandoff, type Handoff } from "@/lib/razorpay"
import { reportFailure } from "@/lib/report"
import { transferBag } from "@/lib/sign-in"

// What a press says when it can't go on, under the button.
const REFUSALS = {
  gone: {
    code: "address_gone",
    message: "That address is no longer in your account. Choose another, or add a new address.",
  },
  saved: {
    code: "saved_address_refused",
    // The Addresses page edits it since lesson 121 (ADR 0096, ADR 0136).
    message:
      "That saved address needs a change before we can deliver to it. Edit it in your addresses, or add a new address.",
  },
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
  presses: {
    code: "rate_limited",
    message: "That's a lot of tries. Wait up to 10 minutes, then try again.",
  },
} as const

/**
 * What a press says when it can't go on: one of the press's own refusals, a total that moved, or a
 * refusal of the backend's in the shared words, such as a reason to refuse cash (ADR 0100).
 */
type PressRefusal =
  | (typeof REFUSALS)[keyof typeof REFUSALS]
  | ReturnType<typeof totalChanged>
  | Readonly<{ code: ErrorCode; message: string }>

/** What a press of Pay or Place order answers, when it doesn't open another page. */
export type PaymentState =
  | Readonly<{
      ok: true
      handoff: Handoff
      /** Every field as it was sent, so the form keeps it under the window. */
      fields: AddressValues
    }>
  | Readonly<{
      ok: false
      code: PressRefusal["code"] | "invalid_address" | GuardCode
      message: string
      /** Each refused field's sentence. */
      errors?: Readonly<Partial<Record<AddressFieldName, string>>>
      /** Every field as it was typed, so the form shows it again. */
      fields: AddressValues
    }>
  | null

/**
 * What the checkout's PIN code lookup answers its island: the PIN code's answer for the bag, or why
 * there is none, with the PIN code it was for.
 */
export type DeliveryLookupState =
  | DeliveryLookupAnswer
  | PinLookupFailure
  | Readonly<{ ok: false; code: "bag_changed" | GuardCode; message: string; pincode: string }>
  | null

const BAG_CHANGED = "Your bag has changed. Go back to your bag and check it."

/**
 * The checkout's PIN code lookup: the island posts the PIN code its field holds once it has six
 * digits, or a saved address's, and the way to pay chosen. The backend answers for the shopper's
 * bag, so its dispatch days count and cash on delivery is judged over its pieces and its total.
 */
export async function lookupDeliveryPin(
  _previous: DeliveryLookupState,
  formData: FormData
): Promise<DeliveryLookupState> {
  const pincode = field(formData, "postal_code")
  if (!isIndianPin(pincode)) return invalidPin(pincode)
  const mode = paymentModeOf(formData.get("provider"))
  try {
    const bag = await readBag()
    if (!bag) return { ok: false, code: "bag_changed", message: BAG_CHANGED, pincode }
    const answer = await readPincode(pincode, { kind: "bag", cartId: bag.id, mode })
    return lookupAnswer(pincode, answer)
  } catch (error) {
    return pinLookupFailure(error, pincode, "checkout_pin_lookup_failed")
  }
}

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

/**
 * What the checkout keeps in the account while Save to my addresses is ticked: a new address, as the
 * default when it is the first, and the number for an account without one. The shopper pays on
 * when a write fails, and the failure is reported.
 */
async function keepInAccount(
  token: string,
  address: DeliveryAddress,
  { saveAddress, savePhone }: AddressChoice,
  isFirst: boolean
): Promise<void> {
  const store = medusa().store.customer
  const query = { fields: "id" }
  const auth = bearer({ token })
  const writes: Promise<unknown>[] = []
  if (saveAddress) {
    // The account's first address becomes its default, as on the Addresses page (ADR 0136).
    writes.push(store.createAddress(savedAddressBody(address, isFirst), query, auth))
  }
  if (savePhone) writes.push(store.update({ phone: address.phone }, query, auth))
  for (const result of await Promise.allSettled(writes)) {
    if (result.status === "rejected") reportFailure("checkout_account_keep_failed", result.reason)
  }
}

/**
 * Says how the cart is delivered, and answers the cart with its total. Medusa works the way to
 * deliver's price out: the form sends neither.
 */
async function deliver(cartId: string, option_id: string, as: Bearer) {
  const fields = (["id", "total", "payment_collection.id"] satisfies CartPath[]).join(",")
  return (await medusa().store.cart.addShippingMethod(cartId, { option_id }, { fields }, as)).cart
}

/**
 * Says how the cart is delivered and paid. Answers Medusa's payment session, or null without one,
 * or the backend's refusal of the payment in its shared words, such as a PIN code nobody serves.
 */
async function openSession(cartId: string, option_id: string, provider_id: string, as: Bearer) {
  const { payment } = medusa().store
  const cart = await deliver(cartId, option_id, as)
  try {
    // A payment session says how the shopper pays. Its amount is the cart's total, from Medusa.
    const opened = await payment.initiatePaymentSession(cart, { provider_id }, {}, as)
    const sessions = opened.payment_collection.payment_sessions
    const session = sessions?.find((one) => one.provider_id === provider_id)
    return session ? { session } : null
  } catch (error) {
    const code = refusalCode(error)
    if (code) return { refusal: { code, message: customerMessage(code) } }
    // The provider didn't answer, so there is nothing to pay yet.
    if (error instanceof FetchError) return null
    throw error
  }
}

/**
 * Pay's own ask of the courier, for a payment session that stands from an earlier press: reopening
 * it skips the payment-sessions route, whose check refuses a PIN code nobody serves, and the
 * address may have changed since. It asks as paying online, which a courier that can't be asked
 * leaves open. Answers the refusal, or null to go on; a read that fails is reported and refuses,
 * so the press can be tried again.
 */
async function refuseUnservedPin(cartId: string, pincode: string): Promise<PressRefusal | null> {
  try {
    const answer = await readPincode(pincode, { kind: "bag", cartId, mode: "prepaid" })
    if (!notServed(answer)) return null
    return { code: "unserviceable_pincode", message: customerMessage("unserviceable_pincode") }
  } catch (error) {
    reportFailure("checkout_pin_check_failed", error)
    return REFUSALS.payment
  }
}

/**
 * Pay's own read of the pause, for a payment session that stands: reopening it skips the
 * payment-sessions route, which refuses while ordering is paused. It asks the backend at the press,
 * and a read that fails refuses, as the PIN code's check does.
 */
async function refusePause(): Promise<PressRefusal | null> {
  try {
    if (!(await readPauseAtPress())) return null
    return { code: "ordering_paused", message: customerMessage("ordering_paused") }
  } catch (error) {
    reportFailure("checkout_pause_check_failed", error)
    return REFUSALS.payment
  }
}

/** Asks Medusa for the order, and opens its page. Comes back when Medusa makes none. */
async function complete(cartId: string, as: Bearer): Promise<void> {
  try {
    // Medusa turns a cart into an order once. A second press gets the same order.
    const placed = await medusa().store.cart.complete(cartId, { fields: "id" }, as)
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
 * Places a cash order in one request to the backend, and opens its page (ADR 0100). The backend
 * refuses it when the bag comes to another total than `shown`, the one the page showed: `due` is
 * the total the bag comes to now. It asks Cloudflare about the security check's token first (ADR
 * 0135). Comes back with what the shopper reads for a refusal.
 */
async function placeCashOrder(
  cartId: string,
  shown: Paise,
  due: Paise,
  as: Bearer,
  turnstileToken: string
): Promise<PressRefusal> {
  const body: PaymentAttemptBody = { provider: "cod", total_paise: shown }
  let placed: PaymentAttemptAnswer
  try {
    placed = await medusa().client.fetch<PaymentAttemptAnswer>(
      storePath`/store/carts/${cartId}/payment-attempts`,
      // The backend counts presses by the shopper's address, so each one carries it.
      {
        method: "POST",
        body,
        headers: {
          ...as,
          ...(await clientIpHeaders()),
          [TURNSTILE_TOKEN_HEADER]: turnstileToken,
        },
      }
    )
  } catch (error) {
    if (isRateLimited(error)) return REFUSALS.presses
    const code = refusalCode(error)
    // The session ended between the page and the press. The bag waits for the sign-in.
    if (code === "sign_in_required") redirect(signInPath("/checkout"))
    if (code === "total_changed") return totalChanged(due)
    // Any other refusal with a shared code, such as a reason to refuse cash, in its own words.
    if (code) return { code, message: customerMessage(code) }
    // Medusa refused the order in its own words, such as an order hook's: nothing is ordered.
    if (error instanceof FetchError && error.status === 400) return REFUSALS.order
    throw error
  }
  // The bag is an order now, so this browser forgets the cart.
  await clearCartId()
  redirect(`/order/confirmed/${placed.order.id}`)
}

/**
 * Pay and Place order: the form on /checkout posts the mobile number, a saved address's id or a new
 * address's fields, and the way to pay. Cash places the order, and paying online answers what
 * Razorpay's window needs. A refused field comes back with its sentence, and every refusal with
 * every field as it was typed. The courier is asked about the delivery PIN code at each press, by
 * the backend or, for a payment that stands, by Pay itself, and its refusal comes back in the
 * shared words.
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

  const typed = addressValuesOf(formData)
  // A saved address's press posts no new address, so a refusal gives the page's own back.
  const opened = checkoutChoice(checkout.address, checkout.customer, checkout.saved).defaults
  const fields = formData.get("address_id") ? { ...opened, phone: typed.phone } : typed
  const refuse = (refusal: PressRefusal) => ({ ok: false, ...refusal, fields }) as const
  const choice = chooseAddress(formData, checkout)
  if (choice === "gone") {
    // Deleted since the page opened: the page reads the account again, without it.
    refresh()
    return refuse(REFUSALS.gone)
  }
  const parsed = TypedAddress.safeParse(choice.fields)
  if (!parsed.success) {
    // Each field's first refusal, the sentence shown under it.
    const refused = Object.entries(z.flattenError(parsed.error).fieldErrors)
    // Of a saved address only the number is a field on the page.
    if (choice.isSaved && refused.some(([name]) => name !== "phone")) return refuse(REFUSALS.saved)
    const errors = Object.fromEntries(refused.map(([name, all]) => [name, all?.[0]]))
    const message = problemsHeading(refused.length)
    return { ok: false, code: "invalid_address", message, errors, fields }
  }

  const { bag, customer } = checkout
  if (!bag || bag.count === 0) redirect("/bag")
  // Medusa names the way to deliver, and the store takes the one it offers.
  const delivery = await readDelivery()
  if (!delivery) return refuse(REFUSALS.delivery)
  if (!(await claimCart(bag.id, token))) redirect(signInPath("/checkout"))
  // The cart is the shopper's now, so every call about it carries their token (ADR 0098).
  const as = bearer({ token })

  // Written whole, and twice: Medusa replaces an address, and the bill goes where the parcel goes.
  const written = addressBody(parsed.data)
  const both = { shipping_address: written, billing_address: written }
  const query = { fields: ["id", ...SESSION_FIELDS].join(",") }
  // The account keeps what it keeps before the order, since cash places it in this same request.
  const [{ cart }] = await Promise.all([
    medusa().store.cart.update(bag.id, both, query, as),
    keepInAccount(token, parsed.data, choice, checkout.saved.length === 0),
  ])
  // The bag holds the details now, so the page reads them again: a phone's cards say them.
  refresh()
  // An online payment that stands can be paid already. Then this press places the order.
  const standing = paymentSession(cart, RAZORPAY)
  if (standing) await complete(cart.id, as)

  if (paymentModeOf(formData.get("payment_mode")) === "cod") {
    const due = toPaise((await deliver(cart.id, delivery.id, as)).total)
    const shown = shownTotal(formData)
    // A page left open since before the checkout sent its total: the page reads it again.
    if (shown === null) return refuse(totalChanged(due))
    // The security check's token, empty where the page shows no check (ADR 0135).
    const turnstileToken = field(formData, "turnstile_token")
    return refuse(await placeCashOrder(cart.id, shown, due, as, turnstileToken))
  }
  // A form posted before the page's script ran has no window to open.
  if (!(await headers()).has("next-action")) return refuse(REFUSALS.window)
  // Nothing is paid on a standing session by now. Opening it again skips Medusa's route that
  // refuses a pause and a PIN code nobody serves, so both are asked here.
  const held =
    standing &&
    ((await refusePause()) ?? (await refuseUnservedPin(cart.id, parsed.data.postal_code)))
  if (held) return refuse(held)
  const fresh = standing ? null : await openSession(cart.id, delivery.id, RAZORPAY, as)
  if (fresh?.refusal) return refuse(fresh.refusal)
  const session = standing ?? fresh?.session
  const prefill = { name: customer.name, email: customer.email, contact: parsed.data.phone }
  const handoff = session && toHandoff(session.data, prefill)
  return handoff ? { ok: true, handoff, fields } : refuse(REFUSALS.payment)
}

/** After the window: hands Medusa the claim and asks for the order. Comes back when there is none. */
export async function finishPayment(sent: unknown): Promise<"changed" | "unconfirmed"> {
  const claim = askedClaim(sent)
  if (!claim) return "unconfirmed"
  const token = await readSessionToken()
  // Without the token Medusa answers the shopper's cart to nobody, as a bag that changed.
  if (!token) return "changed"
  const as = bearer({ token })
  const cart = await readStoredCart(SESSION_FIELDS, as)
  // Razorpay's webhook made the order before this press came back (ADR 0103): Medusa answers that
  // order to the press.
  if (cart?.completed_at) {
    await complete(cart.id, as)
    return "unconfirmed"
  }
  const session = cart && paymentSession(cart, RAZORPAY)
  // Medusa drops the session when the bag changes, so this payment is for another total.
  if (!session) return "changed"

  // Razorpay signed the claim. Medusa's provider checks that, and asks Razorpay for the payment.
  // A session that the webhook is already turning into an order takes no more data, so Medusa
  // refuses the claim, and the press asks for the order all the same.
  const { payment } = medusa().store
  const body = { client_data: claim }
  await payment
    .updatePaymentSession(session.collectionId, session.id, body, {}, as)
    .catch((error: unknown) => {
      if (!(error instanceof FetchError && error.status === 400)) throw error
    })
  await complete(cart.id, as)
  return "unconfirmed"
}
