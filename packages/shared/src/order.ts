import { pieces } from "./copy"
import { formatINR, formatINRTakenOff, paise, type Paise } from "./money"
import { PAYMENT_METHOD_NAMES, type PaymentProvider } from "./payment"

// The order as its buyer follows it: the stages it passes, the steps its timeline walks, its sums
// and how it was paid. The backend's order view answers in these words, and the order's page and
// its emails write them.

/**
 * The order's number as its buyer reads it: "AK-1042" (ADR 0163). The database, the contracts and
 * Admin keep Medusa's own number, 1042.
 */
export function orderNumber(displayId: number): string {
  return `AK-${displayId}`
}

/** Medusa's number from what the operator types: "1042", or "AK-1042" as an email has it. */
export function displayIdOf(text: string): number | null {
  const digits = /^(?:AK-)?([1-9]\d*)$/.exec(text)?.[1]
  return digits ? Number(digits) : null
}

// The order link's two lifetimes (ADR 0145). Every order email links to the order with a token
// the backend signs at send time, and the storefront keeps that token in its httpOnly order cookie
// once the link is opened. The backend's token and the storefront's cookie read the numbers here.

/** How long the order cookie keeps the emailed link's token, so its visitor keeps seeing the order. */
export const ORDER_VIEW_TOKEN_HOURS = 24

/** How long the link in an order email opens the order. */
export const ORDER_EMAIL_LINK_DAYS = 7

// Where the order stands: placed when it exists; packed once Medusa holds its fulfilment, shipped
// and delivered from that fulfilment's dates; cancelled when the operator cancels it in Admin.
export const ORDER_STAGES = ["placed", "packed", "shipped", "delivered", "cancelled"] as const
export type OrderStage = (typeof ORDER_STAGES)[number]

// The steps the order's timeline walks: placed; for cash on delivery, confirmed with the buyer by
// phone before anything is packed; packed; shipped, "On its way"; and delivered, "At your door".
// Each is done on a day, the one current step is where the order stands, and the rest are to come.
export const ORDER_STEPS = ["placed", "confirmed", "packed", "shipped", "delivered"] as const
export type OrderStep = (typeof ORDER_STEPS)[number]

export const ORDER_STEP_STATES = ["done", "current", "upcoming"] as const
export type OrderStepState = (typeof ORDER_STEP_STATES)[number]

/** An order's sums, every amount in paise. */
export type OrderTotals = Readonly<{
  subtotal_paise: Paise
  discount_paise: Paise
  delivery_paise: Paise
  total_paise: Paise
}>

/**
 * The sums from the three amounts an order carries: its pieces before any discount, the delivery,
 * and what the buyer was charged, which no refund lowers. The discount is what the first two
 * exceed the charge by, so a promotion's rounding falls on its row and the rows add up.
 */
export function orderTotals(subtotal: Paise, delivery: Paise, charged: Paise): OrderTotals {
  return {
    subtotal_paise: subtotal,
    discount_paise: paise(Math.max(0, subtotal + delivery - charged)),
    delivery_paise: delivery,
    total_paise: charged,
  }
}

/** The delivery's amount as a summary writes it: "Free" at nought. */
export function deliveryAmount(delivery: Paise): string {
  return delivery === 0 ? "Free" : formatINR(delivery)
}

/** A summary's rows above its total: Subtotal, Discount while there is one, and Delivery. */
export function summaryRows(
  totals: OrderTotals
): readonly Readonly<{ label: string; amount: string }>[] {
  return [
    { label: "Subtotal", amount: formatINR(totals.subtotal_paise) },
    ...(totals.discount_paise > 0
      ? [{ label: "Discount", amount: formatINRTakenOff(totals.discount_paise) }]
      : []),
    { label: "Delivery", amount: deliveryAmount(totals.delivery_paise) },
  ]
}

/** The line under every summary of sums: every price includes its taxes. */
export const PRICES_INCLUDE_TAXES = "Prices include taxes."

/** What cash on delivery promises before the parcel leaves. */
const COD_CONFIRMATION_CALL = "We'll call you to confirm your order before it leaves."

/**
 * How the order is paid, as the confirmation email says it under the sums: the amount once more
 * only where it is still to pay.
 */
export function paymentSentence(method: PaymentProvider, total: Paise): string {
  return method === "cod"
    ? `${PAYMENT_METHOD_NAMES.cod}. Pay ${formatINR(total)} to the courier when your order arrives. ${COD_CONFIRMATION_CALL}`
    : "Paid online."
}

/**
 * What a cancelled order still owes the shopper, on its page and in the cancelled email: what has
 * gone back already, when some has, what hasn't, and that an email says so once it has. The store
 * sends it again by itself (ADR 0170), so it asks nothing of the shopper.
 */
export function refundOwedSentence(
  method: PaymentProvider,
  { started, owed }: Readonly<{ started: Paise; owed: Paise }>
): string {
  const by = method === "cod" ? "to you by UPI" : "to the account you paid from"
  return started > 0
    ? `We've started a refund of ${formatINR(started)}. The other ${formatINR(owed)} you paid goes back ${by} too: that refund hasn't started yet, and we'll email you as soon as it has.`
    : `You paid ${formatINR(owed)}, and all of it goes back ${by}. The refund hasn't started yet: we'll email you as soon as it has.`
}

/**
 * What a cancelled order gives back when the operator had marked some of it as paid (ADR 0170), which
 * is theirs to send by UPI: `by_upi`. Of an order paid online, the refund to the account comes first,
 * begun or not, in the owner's words. Of a part that went by UPI before the cancellation `by_upi` is
 * nought, and nothing more is said: it had an email of its own. A cash order's money all goes back by
 * UPI, and no email follows for what was marked as paid.
 */
export function refundPartsSentence(
  method: PaymentProvider,
  { started, owed, by_upi }: Readonly<{ started: Paise; owed: Paise; by_upi: Paise }>
): string {
  if (method === "cod") {
    if (by_upi === 0 || owed > 0)
      return refundOwedSentence(method, { started, owed: paise(owed + by_upi) })
    return started > 0
      ? `We'll send the other ${formatINR(by_upi)} to you by UPI.`
      : `You paid ${formatINR(by_upi)}, and all of it goes back to you by UPI.`
  }
  if (started + owed === 0) return `We'll send ${formatINR(by_upi)} to you by UPI.`
  const account =
    owed > 0
      ? refundOwedSentence(method, { started, owed })
      : `We've started a refund of ${formatINR(started)} back to the account you paid from.`
  return by_upi > 0
    ? `${account} We'll send the other ${formatINR(by_upi)} to you by UPI.`
    : account
}

/** What a line says under its title: its option, its count, made to order, and what comes with it. */
type LineFacts = Readonly<{
  option: string | null
  quantity: number
  made_to_order: boolean
  included: readonly string[]
}>

/**
 * A line's words under its title, as one sentence after another: "Size: Large. 2 pieces, made to
 * order. Two baskets with lids."
 */
export function lineWords(line: LineFacts): string {
  const option = line.option ? `${line.option}. ` : ""
  const made = line.made_to_order ? ", made to order" : ""
  return [`${option}${pieces(line.quantity)}${made}.`, ...line.included].join(" ")
}
