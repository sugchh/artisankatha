import { BUSINESS } from "./business"
import type { CodRefusalReason } from "./cod"
import { formatINR } from "./money"
import { CASH_ORDERS_RULE, ONLINE_CLOSED, ONLINE_PIECES_RULE, PAYMENT_OPEN } from "./pay-limits"
import { PAYMENT_HOLD_MINUTES } from "./payment-attempt"

const ONLINE_OPENS_IN_A_DAY = "You can pay online again once the first of those is a day old."

// Why cash on delivery is refused, for a shopper who can't pay online just now either (ADR 0204). The
// table's own words for the same reasons send them there. cashRefusedAlone reads it, and doesn't compile
// while a reason is missing.
const CASH_ALONE = {
  cod_disabled: "Cash on delivery isn't offered at the moment.",
  piece_not_eligible: "One piece in your bag can't be paid for on delivery.",
  order_over_limit: `Cash on delivery is for orders up to ${formatINR(BUSINESS.cod.max_order_paise)}.`,
  cash_orders_open: CASH_ORDERS_RULE,
  cod_unavailable_at_pincode: "Cash on delivery isn't available at this PIN code.",
  serviceability_unavailable:
    "We can't check cash on delivery for this PIN code just now. Try again in a few minutes.",
} as const

// The refusals the backend answers with a code, and the sentence a shopper reads for each (ADR
// 0075). The backend's error handler answers a coded refusal with this table's status and words.
// The Medusa JS SDK's error keeps only an answer's status and message, so the storefront reads the
// code back from those two. The words never name a service. A code joins the table in the lesson
// that first needs it, as the old store's table has them.
export const ERROR_CODES = {
  // Medusa's own check refuses a cart that would hold more of a piece than the stall has, and the start
  // of a payment a bag that asks for more than is left. These words stand where a number can be typed.
  // Where none is left, or the shop took the piece off, the start says so, in words of their own (ADR 0194).
  insufficient_inventory: {
    status: 400,
    message: "We don't have that many of this piece. Try a smaller number.",
  },
  // Register's answer for an email whose sign-in already names an account. A shopper's account and
  // an Admin user's get the same words, so the answer doesn't say which (ADR 0089).
  account_exists: {
    status: 409,
    message: "There's already an account with this email. Sign in, or set a new password.",
  },
  // The emailed code was wrong, has expired or took its five tries, so no account is made yet
  // (ADR 0130). The words don't say which: each of the three has the same remedy.
  verification_required: {
    status: 403,
    message: "That code is wrong or has expired. Check the email, or ask for a new code.",
  },
  // The code's email or a password link couldn't go just now. Nothing was made that needs undoing.
  security_email_unavailable: {
    status: 503,
    message: "We couldn't send the email just now. Please try again in a few minutes.",
  },
  // Sign in's one answer for a wrong password and for an email with no account, so the words don't
  // say which of the two was wrong.
  invalid_credentials: {
    status: 401,
    message: "That email and password don't match. Try again, or set a new password.",
  },
  // Sign in's answer for the Admin's email and password: the shop and Admin share one sign-in per
  // email, and a shopper's account is never made on the Admin's (ADR 0093). It comes only after
  // the password matched, so a wrong guess still gets invalid_credentials.
  admin_email: {
    status: 403,
    message: "This email signs in to Admin. Use another email to shop.",
  },
  // The security check didn't pass: Cloudflare refused the token, vouched for another form or site,
  // couldn't be asked, or the request carried none (ADR 0135). The words don't say which.
  turnstile_failed: {
    status: 403,
    message: "We couldn't check that you're a person. Please try again.",
  },
  // A limit on tries refused it (ADR 0091). Register and Sign in show their own words for how long.
  rate_limited: {
    status: 429,
    message: "That's a lot of tries. Wait a moment, then try again.",
  },
  // Why cash on delivery is refused (ADR 0100): the reasons of the shared rule, codBagOffer, each a
  // code of its own, so its sentence reaches the page. Their words send the shopper to pay online. While
  // that is closed to them too, the checkout says the reason alone, and when paying online opens again
  // (cashRefusedAlone, ADR 0204).
  cod_disabled: {
    status: 422,
    message: `${CASH_ALONE.cod_disabled} Please pay online.`,
  },
  piece_not_eligible: {
    status: 422,
    message:
      "One piece in your bag can't be paid for on delivery, so this order needs paying online.",
  },
  order_over_limit: {
    status: 422,
    message: `Cash on delivery is for orders up to ${formatINR(BUSINESS.cod.max_order_paise)}, so please pay online for this one.`,
  },
  // The courier's answer for the delivery PIN code: no courier collects cash there, or the courier
  // can't be asked just now, so nobody vouches for it. A cash order then waits, and paying online
  // goes on.
  cod_unavailable_at_pincode: {
    status: 422,
    message: `${CASH_ALONE.cod_unavailable_at_pincode} Please pay online.`,
  },
  serviceability_unavailable: {
    status: 422,
    message:
      "We can't check cash on delivery for this PIN code just now. Pay online, or try again in a few minutes.",
  },
  // The account, or the mobile number the parcel goes to, has as many cash orders on their way as it can
  // have at one time (ADR 0195). The words don't say which of the two.
  cash_orders_open: {
    status: 422,
    message: `${CASH_ORDERS_RULE} Please pay online for this one, or choose cash again once one has arrived.`,
  },
  // The phone the operator confirms a cash order on is an Indian mobile number.
  phone_invalid: {
    status: 422,
    message:
      "Cash on delivery needs a 10-digit Indian mobile number, so we can confirm your order by phone.",
  },
  // No courier delivers to the PIN code, so no order is placed there, whichever way the shopper
  // pays.
  unserviceable_pincode: {
    status: 422,
    message: "We can't deliver to this PIN code if you pay this way.",
  },
  // An order asked for a bag that no signed-in account holds: the store's checkout needs an account
  // (ADR 0100). The checkout asks for a sign-in first, so a shopper meets this only when the
  // session ended between the page and the press.
  sign_in_required: {
    status: 403,
    message: "Please sign in again to order. Your bag is still here.",
  },
  // The operator paused ordering in Admin (ADR 0126). The checkout's button is off by then, so a
  // shopper meets this only when the pause began after the page was drawn.
  ordering_paused: {
    status: 409,
    message: "Ordering is paused for now. Please check back soon.",
  },
  // The order would come to another total than the checkout page showed, such as after a change to
  // the delivery fee, so nothing is ordered (ADR 0100).
  total_changed: {
    status: 409,
    message: "Your total has changed. Check it, then place your order again.",
  },
  // The bag comes to less than ₹1, as when one promotion gives the pieces and another the delivery
  // (ADR 0194). Razorpay takes no such order, and a courier collects none. The checkout says it in
  // place of the ways to pay, so a shopper meets it at the press only when the total moved meanwhile.
  nothing_to_pay: {
    status: 422,
    message:
      "Nothing is left to pay for this bag, so we can't take the order here. Message us, and we'll help.",
  },
  // Another shopper's payment holds the last of a piece (ADR 0137): the stock is there, but promised
  // to them for a few minutes. Sold out says it's gone; this says it may come back.
  temporarily_reserved: {
    status: 400,
    message: `Someone is paying for the last one right now. If their payment doesn't go through, it's back within ${PAYMENT_HOLD_MINUTES} minutes.`,
  },
  // More pieces than an order paid online can have (ADR 0195). The bag and the checkout say it first, so
  // a shopper meets it at the press only when the bag grew meanwhile.
  too_many_pieces: {
    status: 422,
    message: `${ONLINE_PIECES_RULE} Take some out of your bag, and order them once this one is placed.`,
  },
  // Paying online is closed to the account until a day after the first of these (ADR 0195). The checkout
  // says from when it opens again (onlineClosedSentence).
  unpaid_limit: { status: 429, message: `${ONLINE_CLOSED.unpaid_limit} ${ONLINE_OPENS_IN_A_DAY}` },
  payments_back_limit: {
    status: 429,
    message: `${ONLINE_CLOSED.payments_back_limit} ${ONLINE_OPENS_IN_A_DAY}`,
  },
  // Razorpay couldn't make the payment's order, or this backend has no Razorpay keys (ADR 0137).
  // The words don't name the service, and paying by cash stays open.
  store_not_configured: {
    status: 503,
    message: "Online payment isn't working right now. Please try again in a while.",
  },
  // Cash was chosen for a bag that a payment online may be there for, and Razorpay can't be asked just now
  // (ADR 0196). Paying online goes on.
  payment_unchecked: {
    status: 503,
    message: "We can't check your last payment just now. Try again in a minute.",
  },
  // The attempt's hold ran out before its order was made, and its pieces couldn't be held again.
  attempt_expired: {
    status: 409,
    message: "Time ran out on your payment. Press Pay again to hold your pieces.",
  },
  // The bag, the address or the way to pay changed after Pay was pressed, so the payment no longer
  // matches what would be ordered.
  attempt_superseded: {
    status: 409,
    message: "Your bag or delivery details changed. Check them, then press Pay again.",
  },
  // Admin's facts form: the SKU the operator typed belongs to another variant, so nothing is saved
  // (ADR 0111). The operator reads these words, not a shopper, beside the suggested SKU (ADR 0114).
  sku_taken: {
    status: 409,
    message: "That SKU is already in use. Take the suggested SKU or type another.",
  },
} as const satisfies Record<string, Readonly<{ status: number; message: string }>>

export type ErrorCode = keyof typeof ERROR_CODES

/**
 * The body the backend answers a coded refusal with: Medusa's `type`, the code and its words, and
 * what else the refusal says, such as why an emailed code was refused.
 */
export type ErrorBody = Readonly<{
  type: string
  code: ErrorCode
  message: string
  details?: Readonly<Record<string, string>>
}>

/** Whether a value is one of the table's codes. A name every object has, such as "toString", isn't. */
export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && Object.hasOwn(ERROR_CODES, value)
}

// The codes whose words turn on a detail: the shopper does something else for each answer, and the SDK's
// error keeps only the words. Register's plain answer for an email whose account signs in with Google. A
// bag at the checkout with a piece that is gone for good, in the owner's words (ADR 0194). A press of Pay
// after three unpaid holds in an hour, whose storefront adds from when it can go through (ADR 0195), and
// one while the account's payment for another bag is open, whose storefront adds until when (ADR 0204).
const WORDS_BY_DETAIL: readonly Readonly<{
  code: ErrorCode
  detail: "sign_in" | "reason"
  is: string
  message: string
}>[] = [
  {
    code: "account_exists",
    detail: "sign_in",
    is: "google",
    message: "This email signs in with Google.",
  },
  {
    code: "insufficient_inventory",
    detail: "reason",
    is: "gone",
    message:
      "A piece in your bag is no longer available. Go back to your bag to take it out, then order the rest.",
  },
  {
    code: "rate_limited",
    detail: "reason",
    is: "holds_an_hour",
    message: ONLINE_CLOSED.holds_an_hour,
  },
  { code: "rate_limited", detail: "reason", is: "payment_open", message: PAYMENT_OPEN },
]

/** The sentence a shopper reads for a code, which a detail of the refusal can pick. */
export function customerMessage(
  code: ErrorCode,
  details?: Readonly<{ sign_in?: string; reason?: string }>
): string {
  const own = WORDS_BY_DETAIL.find((one) => one.code === code && details?.[one.detail] === one.is)
  return own?.message ?? ERROR_CODES[code].message
}

/** Why cash on delivery is refused, in words that send the shopper nowhere (ADR 0204). */
export function cashRefusedAlone(reason: CodRefusalReason): string {
  // The number is the shopper's to put right, and its words name no other way.
  return reason === "phone_invalid" ? customerMessage(reason) : CASH_ALONE[reason]
}

/**
 * The code of a refusal, read back from its status and its message. The backend answers every
 * coded refusal with the table's words as its message, so the pair names the code. Any other
 * answer, Medusa's own wording included, names none.
 */
export function errorCodeOf(status: number, message: string): ErrorCode | undefined {
  const own = WORDS_BY_DETAIL.find((one) => one.message === message)
  if (own && ERROR_CODES[own.code].status === status) return own.code
  return (Object.keys(ERROR_CODES) as ErrorCode[]).find(
    (code) => ERROR_CODES[code].status === status && ERROR_CODES[code].message === message
  )
}
