"use server"

import {
  CASH_ON_DELIVERY,
  COD_REFUSAL_REASONS,
  attemptMaySettle,
  cashRefusedAlone,
  customerMessage,
  isIndianPin,
  onlineClosedSentence,
  paymentOpenSentence,
  toPaise,
  type ErrorCode,
  type PaymentAttemptBody,
  type PaymentAttemptConfirmBody,
  type PaymentAttemptDTO,
  type PaymentProvider,
} from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { refresh } from "next/cache"
import { headers } from "next/headers"
import { redirect, unstable_rethrow } from "next/navigation"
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
import { confirmingPagePath, orderPagePath } from "@/lib/confirming"
import { confirmAttempt, isBrowsersFault, readBagOrder, startAttempt } from "@/lib/data/attempt"
import { readCheckout, readPayments } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { endSession } from "@/lib/ended-session"
import { readOnlineClosed, readPaymentOpenUntil, readPressClosed } from "@/lib/data/online-payment"
import {
  invalidPin,
  pinLookupFailure,
  readPincode,
  type PinLookupFailure,
} from "@/lib/data/pincode"
import { clearCartId, readSessionToken, writePayingAttempt } from "@/lib/medusa/cookies"
import { isMedusaId, isRateLimited, isUnauthorized, refusalCode } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { onlineClosedWords } from "@/lib/pay-limits"
import { holdSecondsLeft, holdSentence, type PaymentHold } from "@/lib/payment-hold"
import { readBag, readOrderedBagId, type CartPath } from "@/lib/data/bag"
import { bearer, type Bearer } from "@/lib/data/session"
import { askedClaim, toHandoff, type Handoff } from "@/lib/razorpay"
import { reportFailure } from "@/lib/report"
import { transferBag } from "@/lib/sign-in"

const BAG_CHANGED = "Your bag has changed. Go back to your bag and check it."

// What a press says when it can't go on, under the button.
const REFUSALS = {
  bag: { code: "bag_changed", message: BAG_CHANGED },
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
    message: "The payment window didn't open. Try again, or choose cash on delivery.",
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
      /** The hold the press started, or reopened with its deadline unmoved (ADR 0137). */
      attempt: PaymentHold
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
    await endSession(error, "/checkout")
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

const TOTAL_FIELDS = (["id", "total"] satisfies CartPath[]).join(",")

/**
 * Says how the cart is delivered, and answers the cart with its total. Medusa works the way to
 * deliver's price out: the form sends neither.
 */
async function deliver(cartId: string, option_id: string, as: Bearer) {
  const query = { fields: TOTAL_FIELDS }
  return (await medusa().store.cart.addShippingMethod(cartId, { option_id }, query, as)).cart
}

const PIECE_GONE = customerMessage("insufficient_inventory", { reason: "gone" })

/**
 * What the shopper reads for a refusal of the backend's: its shared words. Another failure is thrown on.
 * The checkout has no number to make smaller, so a bag that asks for more of a piece than is left is sent
 * back to the bag, whose page says how many there are. So is one with a piece that is gone, in words that
 * say so (ADR 0194).
 */
function backendRefusal(error: unknown): PressRefusal {
  const code = refusalCode(error)
  if (!code) throw error
  if (code !== "insufficient_inventory") return { code, message: customerMessage(code) }
  const isGone = error instanceof FetchError && error.message === PIECE_GONE
  return { code, message: isGone ? PIECE_GONE : BAG_CHANGED }
}

/**
 * A press's answer when the bag comes to another total than the page showed. The start itself brings
 * the bag to today's prices (ADR 0194), so what it comes to is read after the start refused. A read that
 * fails is reported, and the words then name no total: the page draws the bag again either way.
 */
async function movedTotal(
  cartId: string,
  provider: PaymentProvider,
  as: Bearer
): Promise<PressRefusal> {
  try {
    const { cart } = await medusa().store.cart.retrieve(cartId, { fields: TOTAL_FIELDS }, as)
    return totalChanged(toPaise(cart.total), provider)
  } catch (error) {
    reportFailure("checkout_total_unread", error)
    return { code: "total_changed", message: customerMessage("total_changed") }
  }
}

/** How the backend words the pause after three unpaid holds in an hour, which names no time. */
const HOLDS_AN_HOUR = customerMessage("rate_limited", { reason: "holds_an_hour" })

/**
 * What a press of Pay says while paying online is closed to the account (ADR 0195): why, and from when it
 * opens again, which the refusal doesn't say, so the store is asked. The hour's pause is short, and cash
 * on delivery goes on beside it, so it is named where this bag can have it now. When nobody answers, the
 * refusal's own words stand.
 */
async function closedSentence(
  refused: string,
  { cartId, pincode, as }: Readonly<{ cartId: string; pincode: string; as: Bearer }>
): Promise<string> {
  const closed = await readPressClosed(as)
  if (!closed) return refused
  const isPause = closed.reason === "holds_an_hour"
  return onlineClosedSentence(closed, new Date(), isPause && (await takesCash(cartId, pincode)))
}

/** How the backend words a payment that is open for another bag, which names no time. */
const PAYMENT_OPEN = customerMessage("rate_limited", { reason: "payment_open" })

/**
 * What a press says while the account has a payment open for another bag, such as on another device (ADR
 * 0204): until when, which the store is asked for. The refusal's own words stand when nobody answers, and
 * when the hold ended meanwhile.
 */
async function openSentence(as: Bearer): Promise<string> {
  const until = await readPaymentOpenUntil(as)
  return until ? paymentOpenSentence(until, new Date()) : PAYMENT_OPEN
}

/**
 * Whether the checkout offers cash on delivery for the bag at a PIN code now, as its card does: by the
 * store's ways to pay, the pieces and their total, the courier and the account's cash orders. No while
 * nobody can say.
 */
async function takesCash(cartId: string, pincode: string): Promise<boolean> {
  try {
    const [answer, payments] = await Promise.all([
      readPincode(pincode, { kind: "bag", cartId, mode: "prepaid" }),
      readPayments(),
    ])
    return answer.cod_available && payments.some(({ id }) => id === CASH_ON_DELIVERY)
  } catch (error) {
    reportFailure("checkout_cash_unread", error)
    return false
  }
}

/**
 * The bag is an order now: this browser forgets it, and the order's page opens. A bag that the shopper has
 * filled since stays. The header is drawn again, since what it says of the bag is as old as the page.
 */
async function openOrder(orderId: string, cartId: string): Promise<never> {
  await clearCartId(cartId)
  refresh()
  redirect(orderPagePath(orderId))
}

/**
 * Opens what became of a payment that a press found (ADR 0196): its order, or the payment-confirming page
 * while there is none yet, which keeps the bag until there is. Comes back when nobody has paid.
 */
async function openPaid({ attempt_id, cart_id, order, paid }: PaymentAttemptDTO): Promise<void> {
  if (order) await openOrder(order.id, cart_id)
  if (paid) redirect(confirmingPagePath(attempt_id))
}

/** A start of the bag's attempt: the attempt, or what the shopper reads for a refusal. */
type Started = Readonly<{ attempt: PaymentAttemptDTO }> | Readonly<{ refusal: PressRefusal }>

/**
 * Starts the bag's payment attempt, which holds its pieces (ADR 0137), or places its cash order in
 * the same request (ADR 0100). The backend refuses an attempt when the bag comes to another total
 * than the page showed, `body.total_paise`. Any other refusal of the backend's comes back in the
 * shared words, such as a piece another shopper is paying for or that the shop doesn't sell any more, a
 * reason to refuse cash, or a PIN code nobody serves.
 */
async function start(
  cartId: string,
  body: PaymentAttemptBody,
  as: Bearer,
  { pincode, turnstileToken }: Readonly<{ pincode: string; turnstileToken?: string }>
): Promise<Started> {
  try {
    return { attempt: await startAttempt(cartId, body, as, turnstileToken) }
  } catch (error) {
    const code = refusalCode(error)
    const said = error instanceof FetchError ? error.message : null
    if (code && said === PAYMENT_OPEN) return { refusal: { code, message: await openSentence(as) } }
    // The account is at a limit of its day, or has left three holds of the last hour unpaid (ADR 0195).
    const isPause = said === HOLDS_AN_HOUR
    if (code === "unpaid_limit" || code === "payments_back_limit" || (code && isPause)) {
      const refused = isPause ? HOLDS_AN_HOUR : customerMessage(code)
      const message = await closedSentence(refused, { cartId, pincode, as })
      return { refusal: { code, message } }
    }
    if (isRateLimited(error)) return { refusal: REFUSALS.presses }
    // The session ended between the page and the press. The bag waits for the sign-in.
    if (code === "sign_in_required" || isUnauthorized(error)) redirect(signInPath("/checkout"))
    if (code === "total_changed") {
      return { refusal: await movedTotal(cartId, body.provider, as) }
    }
    if (code) return { refusal: backendRefusal(error) }
    if (error instanceof FetchError) {
      // Razorpay didn't answer the backend, or the backend failed: nothing is held to pay for.
      if (body.provider === "razorpay") return { refusal: REFUSALS.payment }
      // Medusa refused the order in its own words, such as an order hook's: nothing is ordered.
      if (error.status === 400) return { refusal: REFUSALS.order }
    }
    throw error
  }
}

/**
 * Places a cash order in one request to the backend, and opens its page (ADR 0100), or what became of
 * the payment online that the bag has already (ADR 0196). It asks Cloudflare about the security check's
 * token first (ADR 0135). Comes back with what the shopper reads for a refusal.
 */
async function placeCashOrder(
  cartId: string,
  body: PaymentAttemptBody,
  as: Bearer,
  check: Readonly<{ pincode: string; turnstileToken: string }>
): Promise<PressRefusal> {
  const started = await start(cartId, body, as, check)
  if ("refusal" in started) return started.refusal
  await openPaid(started.attempt)
  // A cash start that answered no order: nothing is ordered, and the press can be tried again.
  reportFailure("checkout_cash_unplaced", new Error(started.attempt.status))
  return REFUSALS.order
}

/**
 * A cash order's refusal, for a shopper who can't pay online just now either (ADR 0195), by what the page
 * reads before a press. Its shared words send them there, so the words that say when paying online opens
 * again go in their place. The cash orders on their way may be the mobile number's, which no page can know,
 * so they are named too. While a payment of theirs is open, paying online may be refused for this bag, so
 * the reason stands alone (ADR 0204). The wrong mobile number is theirs to put right, and its words send
 * them nowhere.
 */
async function whileOnlineClosed(
  refusal: PressRefusal,
  count: number,
  as: Bearer
): Promise<PressRefusal> {
  const code = COD_REFUSAL_REASONS.find((reason) => reason === refusal.code)
  if (!code || code === "phone_invalid") return refusal
  const online = await readOnlineClosed(as)
  const closed = onlineClosedWords(count, online, new Date())
  const alone = cashRefusedAlone(code)
  if (closed === null) return online ? { code, message: alone } : refusal
  return { code, message: code === "cash_orders_open" ? `${alone} ${closed}` : closed }
}

/**
 * The bag that a press's page was drawn from, as its form names it (ADR 0203), or null for a page that was
 * drawn before the form named one, which is taken for a page of the browser's own bag.
 */
function bagOfPage(formData: FormData): string | null {
  return formData.has("bag") ? field(formData, "bag") : null
}

/**
 * How long a press goes on asking for a bag that another press has: the 15 seconds that the start itself
 * waits, and so often at the most, since each write waits two of them.
 */
const BUSY_BAG = { ms: 15_000, tries: 8 } as const

/**
 * Opens the order that another press made of the bag while this one was on its way, as when Place order goes
 * out twice at once. Medusa changes no bag that is an order, so this press never reached its start, which
 * answers such a bag with its order and makes no other (ADR 0137). So the start is asked now, with the press
 * as it was sent. Comes back when the bag is no order, or when nobody answers for it, and when the page was
 * drawn from another bag than the cookie names: the start is asked for the page's own bag alone (ADR 0203).
 */
async function openOrderMade(formData: FormData): Promise<void> {
  const [token, bagId] = await Promise.all([
    readSessionToken(),
    readOrderedBagId().catch(() => null),
  ])
  if (!token || !bagId || (bagOfPage(formData) ?? bagId) !== bagId) return
  const provider = paymentModeOf(formData.get("payment_mode")) === "cod" ? "cod" : "razorpay"
  const body: PaymentAttemptBody = { provider, total_paise: shownTotal(formData) ?? 0 }
  const check = field(formData, "turnstile_token")
  const made = await startAttempt(bagId, body, bearer({ token }), check).catch(() => null)
  if (made?.order) await openOrder(made.order.id, made.cart_id)
}

/**
 * Opens what became of the bag that a page was drawn from, when the browser holds another one by now, or none
 * (ADR 0203): the order that another tab opened, or a payment for it that is there, which is settled first.
 * It starts nothing. Comes back when the bag became neither, and when it isn't the shopper's or doesn't
 * exist, which nothing here tells apart.
 */
async function openWhatBecameOf(cartId: string, as: Bearer): Promise<void> {
  const { order, paid_attempt } = await readBagOrder(cartId, as)
  if (order) await openOrder(order.id, cartId)
  if (paid_attempt) await openPaidFirst(paid_attempt.attempt_id)
}

/** What Pay's answer says of the hold it started: the deadline counted on this server's clock. */
function holdOf(attempt: PaymentAttemptDTO): PaymentHold {
  return {
    id: attempt.attempt_id,
    seconds_left: holdSecondsLeft(attempt.expires_at, Date.now()),
    hold: holdSentence(attempt.expires_at),
  }
}

/**
 * Pay and Place order: the form on /checkout posts the mobile number, a saved address's id or a new
 * address's fields, the way to pay and the total the page showed. Both start the bag's payment
 * attempt (ADR 0137): cash places the order, and paying online holds the pieces and answers what
 * Razorpay's window needs, with the hold's deadline. A refused field comes back with its sentence,
 * and every refusal with every field as it was typed. The backend asks the courier about the
 * delivery PIN code and reads the pause at each start, and its refusal comes back in the shared
 * words. Of two presses at once, the one that comes second opens the order that the first one made.
 * So does a press in a tab that stayed open while another one ordered the bag, and a page of an older bag
 * never pays for the one that the browser holds now (ADR 0203).
 */
export async function startPayment(
  _previous: PaymentState,
  formData: FormData
): Promise<PaymentState> {
  const until = Date.now() + BUSY_BAG.ms
  for (let tries = 1; ; tries += 1) {
    try {
      return await pressed(formData)
    } catch (error) {
      if (!(error instanceof FetchError)) throw error
      // The session ended between two of the press's calls.
      if (isUnauthorized(error)) redirect(signInPath("/checkout"))
      await openOrderMade(formData)
      // While another press has the bag, a write waits two seconds for it and answers 409. The press then
      // goes again, and writes what it wrote before.
      const isOver = tries === BUSY_BAG.tries || Date.now() >= until
      if (error.status !== 409 || isOver) throw error
    }
  }
}

async function pressed(formData: FormData): Promise<PaymentState> {
  // The page asks for a sign-in, and a post can come without the page. So the function asks too.
  const token = await readSessionToken()
  if (!token) redirect(signInPath("/checkout"))
  const checkout = await readCheckout("press")
  if (!checkout) redirect(signInPath("/checkout"))
  const { bag, customer } = checkout
  // The cart is the shopper's once they claimed it, so every call about it carries their token (ADR 0098).
  const as = bearer({ token })
  const drawnFrom = bagOfPage(formData)
  const isOfAnotherBag = drawnFrom !== null && drawnFrom !== bag?.id
  if (isOfAnotherBag) await openWhatBecameOf(drawnFrom, as)
  if (checkout.paidAttempt) await openPaidFirst(checkout.paidAttempt)

  const typed = addressValuesOf(formData)
  // A saved address's press posts no new address, so a refusal gives the page's own back.
  const opened = checkoutChoice(checkout.address, checkout.customer, checkout.saved).defaults
  const fields = formData.get("address_id") ? { ...opened, phone: typed.phone } : typed
  const refuse = (refusal: PressRefusal) => ({ ok: false, ...refusal, fields }) as const
  if (isOfAnotherBag && bag) {
    // The page is drawn again, as the page of the bag that the browser holds.
    refresh()
    return refuse(REFUSALS.bag)
  }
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

  if (!bag) await openOrderMade(formData)
  if (!bag || bag.count === 0) redirect("/bag")
  // Medusa names the way to deliver, and the store takes the one it offers.
  const delivery = await readDelivery()
  if (!delivery) return refuse(REFUSALS.delivery)

  // Written whole, and twice: Medusa replaces an address, and the bill goes where the parcel goes.
  const written = addressBody(parsed.data)
  const both = { shipping_address: written, billing_address: written }
  let isTheirs: boolean
  try {
    isTheirs = await claimCart(bag.id, token)
    // The account keeps what it keeps before the order, since cash places it in this same request.
    if (isTheirs) {
      await Promise.all([
        medusa().store.cart.update(bag.id, both, { fields: "id" }, as),
        keepInAccount(token, parsed.data, choice, checkout.saved.length === 0),
      ])
    }
  } catch (error) {
    // Medusa prices the bag again at both, so a piece the shop took off is refused here (ADR 0194).
    return refuse(backendRefusal(error))
  }
  if (!isTheirs) redirect(signInPath("/checkout"))
  // The bag holds the details now, so the page reads them again: a phone's cards say them.
  refresh()

  const provider: PaymentProvider =
    paymentModeOf(formData.get("payment_mode")) === "cod" ? "cod" : "razorpay"
  // A form posted before the page's script ran has no window to open, so Pay holds nothing for it.
  if (provider === "razorpay" && !(await headers()).has("next-action")) {
    return refuse(REFUSALS.window)
  }
  const due = toPaise((await deliver(bag.id, delivery.id, as)).total)
  const shown = shownTotal(formData)
  // A page left open since before the checkout sent its total: the page reads it again.
  if (shown === null) return refuse(totalChanged(due, provider))
  const body: PaymentAttemptBody = { provider, total_paise: shown }
  const pincode = parsed.data.postal_code
  if (provider === "cod") {
    // The security check's token, empty where the page shows no check (ADR 0135).
    const turnstileToken = field(formData, "turnstile_token")
    const refusal = await placeCashOrder(bag.id, body, as, { pincode, turnstileToken })
    return refuse(await whileOnlineClosed(refusal, bag.count, as))
  }

  // Pay holds the pieces for the hold's minutes, and a second press answers the same attempt with
  // the same deadline while nothing has changed (ADR 0137).
  const started = await start(bag.id, body, as, { pincode })
  if ("refusal" in started) return refuse(started.refusal)
  const { attempt } = started
  // Paid before this press, whoever made the order: Razorpay's webhook (ADR 0103) or the press itself.
  await openPaid(attempt)
  if (!attempt.razorpay) {
    reportFailure("checkout_start_unexpected", new Error(attempt.status))
    return refuse(REFUSALS.payment)
  }
  // Sign in names the payment, should the shopper be signed out before it is an order (ADR 0204).
  await writePayingAttempt(attempt.attempt_id)
  const prefill = { name: customer.name, email: customer.email, contact: parsed.data.phone }
  return {
    ok: true,
    handoff: toHandoff(attempt.razorpay, prefill),
    attempt: holdOf(attempt),
    fields,
  }
}

/** The attempt once the backend has settled it with Razorpay, or null when the confirm fails. */
async function settledAttempt(
  attemptId: string,
  body: PaymentAttemptConfirmBody,
  as: Bearer
): Promise<PaymentAttemptDTO | null> {
  try {
    return await confirmAttempt(attemptId, body, as)
  } catch (error) {
    // The job that finishes late payments settles one that Razorpay holds all the same (ADR 0138). A
    // refusal of what the browser sent is no report: any browser can send it, as often as it likes (ADR
    // 0150).
    if (!isBrowsersFault(error, attemptId)) reportFailure("checkout_confirm_failed", error)
    return null
  }
}

/** Where a confirm that made no order leaves the payment. */
type Unsettled = "changed" | "unconfirmed"

/**
 * Confirms an attempt's payment, which the backend checks with Razorpay before it makes the order,
 * and opens the order. Comes back when there is none: "unconfirmed" while the payment may still
 * become an order, which the checkout follows on the payment-confirming page; "changed" when the
 * attempt can't take it, since the bag changed while the shopper paid, and the payment is refunded
 * (ADR 0138). The page decides by the same shared rule. A payment refunded for any other reason, as
 * when a piece went to another shopper or the store couldn't make the order, goes to that page too,
 * which says so without a word of the bag (ADR 0190).
 */
async function confirm(attemptId: string, body: PaymentAttemptConfirmBody): Promise<Unsettled> {
  const token = await readSessionToken()
  const confirmed = token && (await settledAttempt(attemptId, body, bearer({ token })))
  // The shopper has paid, so a confirm that fails never reads as a failed payment. The payment-confirming
  // page asks for the sign-in again when the session has ended, and then follows the attempt.
  if (!confirmed) return "unconfirmed"
  // On time, or late with the pieces still free: the order (ADR 0137).
  if (confirmed.order) await openOrder(confirmed.order.id, confirmed.cart_id)
  // Holding, settling, or past its deadline with a late payment still able to reach it.
  if (attemptMaySettle(confirmed)) return "unconfirmed"
  const { refund_reason = "bag_changed" } = confirmed
  return refund_reason === "bag_changed" ? "changed" : "unconfirmed"
}

/**
 * Opens what became of a payment that the checkout's read found, before the press writes anything (ADR
 * 0196). A piece that is off the shop by now has the bag's address refused, and another total deletes the
 * payment's session, so either write could come between the shopper and an order that is paid for. It
 * settles the payment as the window's confirm does, and starts nothing. Comes back when the payment goes
 * back, since the bag changed after it, and the press then starts afresh.
 */
async function openPaidFirst(attemptId: string): Promise<void> {
  if ((await confirm(attemptId, {})) !== "changed") openConfirming(attemptId)
}

/**
 * The payment-confirming page. Back then asks the store for the checkout again, and never shows this one
 * with its Pay.
 */
function openConfirming(attemptId: string): never {
  refresh()
  redirect(confirmingPagePath(attemptId))
}

/** Whether what the browser sent can be an attempt's id, which goes into a path. */
const isAttemptId = (sent: unknown): sent is string =>
  typeof sent === "string" && isMedusaId(sent, "pa")

/** After the window: confirms the payment Razorpay handed back, with the fields it signed. */
export async function finishPayment(attemptId: unknown, sent: unknown): Promise<Unsettled> {
  const claim = askedClaim(sent)
  if (!claim || !isAttemptId(attemptId)) return "unconfirmed"
  return confirm(attemptId, claim)
}

/**
 * What the checkout asks once its payment window is gone and handed no payment back: closed by the shopper,
 * or never opened (ADR 0203). They may have paid all the same, in another tab or at the bank. An order opens,
 * and a payment that isn't one yet opens the payment-confirming page. Comes back with "unpaid" once the store
 * knows that nobody has paid and nothing is ordered, with "unknown" while nobody can say, and with "changed"
 * when the payment goes back since the bag isn't what it was for any more. It never fails: the page then
 * says no more than it knows.
 */
export async function lookForPayment(
  attemptId: unknown
): Promise<"unpaid" | "unknown" | "changed"> {
  const token = await readSessionToken()
  if (!token || !isAttemptId(attemptId)) return "unknown"
  const as = bearer({ token })
  const attempt = await settledAttempt(attemptId, {}, as)
  if (!attempt) return "unknown"
  if (attempt.order) await openOrder(attempt.order.id, attempt.cart_id)
  if (attempt.refund_reason === "bag_changed") return "changed"
  // Only a payment makes an attempt settle, and that page says why another one goes back.
  if (attempt.status === "settling" || attempt.refund_reason) openConfirming(attemptId)
  // Its hold is over or another press took its place, such as a cash order's, so the bag may be an order.
  if (attempt.status === "expired") {
    try {
      await openWhatBecameOf(attempt.cart_id, as)
    } catch (error) {
      unstable_rethrow(error)
      // Its order is being made that very moment, and the next press waits for it (ADR 0203).
      const isBusy = error instanceof FetchError && error.status === 409
      if (!isBusy) reportFailure("checkout_confirm_failed", error)
      return "unknown"
    }
  }
  return attempt.unread ? "unknown" : "unpaid"
}
