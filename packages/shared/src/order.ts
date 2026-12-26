import { pieces } from "./copy"
import { formatINR, formatINRTakenOff, paise, splitPaise, toPaise, type Paise } from "./money"
import { PAYMENT_METHOD_NAMES, type PaymentProvider } from "./payment"
import { REFUND_WORKING_DAYS } from "./payment-attempt"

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
// and delivered from that fulfilment's dates; returning from the courier's first scan that says the
// parcel comes back, and returned once the warehouse has it (ADR 0206); cancelled when the operator
// cancels it in Admin.
export const ORDER_STAGES = [
  "placed",
  "packed",
  "shipped",
  "delivered",
  "returning",
  "returned",
  "cancelled",
] as const
export type OrderStage = (typeof ORDER_STAGES)[number]

/** The stages of an order that won't reach its buyer any more. */
export type StageOfNoArrival = Extract<OrderStage, "returning" | "returned" | "cancelled">

/** Whether an order won't reach its buyer: it was cancelled, or the courier couldn't deliver its parcel. */
export function wontArrive(stage: OrderStage): stage is StageOfNoArrival {
  return stage === "cancelled" || stage === "returning" || stage === "returned"
}

// The steps the order's timeline walks: placed; for cash on delivery, confirmed with the buyer by
// phone before anything is packed; packed; shipped, "On its way"; and delivered, "At your door".
// Each is done on a day, the one current step is where the order stands, and the rest are to come.
export const ORDER_STEPS = ["placed", "confirmed", "packed", "shipped", "delivered"] as const
export type OrderStep = (typeof ORDER_STEPS)[number]

export const ORDER_STEP_STATES = ["done", "current", "upcoming"] as const
export type OrderStepState = (typeof ORDER_STEP_STATES)[number]

/**
 * An order's sums, every amount in paise. The rows add up: the subtotal less the discount, with the
 * delivery and what was paid for pieces that an edit took out, less what isn't paid yet, is the total.
 */
export type OrderTotals = Readonly<{
  subtotal_paise: Paise
  discount_paise: Paise
  delivery_paise: Paise
  /** What the buyer was charged. */
  total_paise: Paise
  /** What was paid for pieces that an edit took out since. Its refund is a line of its own. */
  taken_out_paise?: Paise
  /** What the order comes to beyond what was charged, as for a piece that an edit added. */
  unpaid_paise?: Paise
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

/** What an order's page and emails add up, in Medusa's rupees. */
export type OrderPrices = Readonly<{
  /** Each line: the price of all its pieces, and what a promotion takes off them. */
  lines: readonly Readonly<{ price: number; discount: number }>[]
  delivery: number
  /** What the buyer was charged. */
  charged: Paise
}>

/** Medusa keeps fractions of a paisa, so an order and its payments can round a paisa apart. */
const ROUNDING_PAISE = 1

/**
 * An order's lines and its sums, worked out once from what its pieces cost (ADR 0194). The order is
 * rounded to paise once, as its payment was, and its lines and its delivery add up to it. When it
 * comes to something else than the buyer was charged, an edit changed it since, and the difference
 * is named for what it is: no page passes it off as a discount.
 */
export function orderAmounts({ lines, delivery, charged }: OrderPrices): Readonly<{
  /** What the buyer pays for each line, in the lines' order. */
  lines: Paise[]
  totals: OrderTotals
}> {
  const nets = lines.map(({ price, discount }) => price - discount)
  const sum = (amounts: readonly number[]) => amounts.reduce((all, one) => all + one, 0)
  const worked = toPaise(sum(nets) + delivery)
  const apart = charged - worked
  const comesTo = Math.abs(apart) <= ROUNDING_PAISE ? charged : worked
  const parts = splitPaise([...nets, delivery], comesTo)
  const delivery_paise = parts.pop()!
  // The pieces' own price, and without a promotion what they come to: a rounding is no discount.
  const hasDiscount = toPaise(sum(lines.map(({ discount }) => discount))) > 0
  const subtotal = hasDiscount
    ? toPaise(sum(lines.map(({ price }) => price)))
    : paise(comesTo - delivery_paise)
  return {
    lines: parts,
    totals: {
      ...orderTotals(subtotal, delivery_paise, comesTo),
      total_paise: charged,
      ...(charged > comesTo && { taken_out_paise: paise(charged - comesTo) }),
      ...(charged < comesTo && { unpaid_paise: paise(comesTo - charged) }),
    },
  }
}

/** The delivery's amount as a summary writes it: "Free" at nought. */
export function deliveryAmount(delivery: Paise): string {
  return delivery === 0 ? "Free" : formatINR(delivery)
}

/**
 * A summary's rows above its total: Subtotal, Discount while there is one, and Delivery; then what an
 * edit changed since the order was paid, while it did.
 */
export function summaryRows(
  totals: OrderTotals
): readonly Readonly<{ label: string; amount: string }>[] {
  return [
    { label: "Subtotal", amount: formatINR(totals.subtotal_paise) },
    ...(totals.discount_paise > 0
      ? [{ label: "Discount", amount: formatINRTakenOff(totals.discount_paise) }]
      : []),
    { label: "Delivery", amount: deliveryAmount(totals.delivery_paise) },
    ...(totals.taken_out_paise
      ? [{ label: "Pieces taken out", amount: formatINR(totals.taken_out_paise) }]
      : []),
    ...(totals.unpaid_paise
      ? [{ label: "Not paid yet", amount: formatINRTakenOff(totals.unpaid_paise) }]
      : []),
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
 * sends it again by itself (ADR 0191), so it asks nothing of the shopper.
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
 * What a cancelled order gives back when the operator had marked some of it as paid (ADR 0191), which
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

/** The money of a cancelled order of which some had gone back before (ADR 0205). */
export type RefundSince = Readonly<{
  /** What the buyer was charged. */
  paid: Paise
  /** What had gone back before the order was cancelled. */
  earlier: Paise
  /** What has gone back in all, with what went earlier. */
  started: Paise
  /** What hasn't started back yet. */
  owed: Paise
  /** What had been marked as paid, and the operator still sends by UPI. */
  by_upi: Paise
}>

/** An amount that goes back, and the words for it. */
type PartBack = Readonly<{ amount: number; said: (amount: string) => string }>

/**
 * Each part that has an amount, in its words. The last is "the other ₹1,348" when all that is named comes
 * to what was paid. It doesn't when some had gone by UPI before, which had an email of its own.
 */
function partsInWords(
  { paid, started, owed, by_upi }: RefundSince,
  parts: readonly PartBack[]
): string[] {
  const there = parts.filter(({ amount }) => amount > 0)
  const last = started + owed + by_upi >= paid ? there.length - 1 : -1
  return there.map(({ amount, said }, index) =>
    said(`${index === last ? "the other " : ""}${formatINR(paise(amount))}`)
  )
}

/** What went back before the order was cancelled: all that was paid, or the part of it. */
const sentEarlier = ({ paid, earlier }: RefundSince) =>
  earlier >= paid
    ? `We sent back everything you paid, ${formatINR(earlier)}, earlier`
    : `We sent back ${formatINR(earlier)} earlier`

/**
 * What a cancelled order gives back when some had gone back before it was cancelled (ADR 0205): what went
 * earlier, then the refund that has started since, the one that hasn't, and what comes by UPI, each only
 * when there is one. With none of them it promises nothing more.
 */
export function refundSinceSentence(method: PaymentProvider, since: RefundSince): string {
  const { earlier, started, owed, by_upi } = since
  const cash = method === "cod"
  // A cash order's money all goes back by UPI, so while some of it is owed that is one part.
  const waits = cash && owed > 0 ? by_upi : 0
  const parts = partsInWords(since, [
    {
      amount: started - earlier,
      said: (amount) =>
        cash
          ? `We've sent ${amount} back to you by UPI.`
          : `We've started a refund of ${amount}, back to the account you paid from. It should reach you within ${REFUND_WORKING_DAYS}.`,
    },
    {
      amount: owed + waits,
      said: (amount) =>
        `The refund of ${amount} hasn't started yet. It goes to ${cash ? "you by UPI" : "the account you paid from"}. We'll email you as soon as it has started.`,
    },
    { amount: by_upi - waits, said: (amount) => `We'll send ${amount} to you by UPI.` },
  ])
  return [`${sentEarlier(since)}.`, ...parts].join(" ")
}

/** The same in one sentence, begun or not, for the cancelled email's preview line. */
export function refundSinceLine(method: PaymentProvider, since: RefundSince): string {
  const { earlier, started, owed, by_upi } = since
  const cash = method === "cod"
  const refunded = started - earlier + owed
  const parts = partsInWords(since, [
    {
      amount: cash ? 0 : refunded,
      said: (amount) => `${amount} goes back to the account you paid from`,
    },
    {
      amount: cash ? refunded + by_upi : by_upi,
      said: (amount) => `${amount} goes back to you by UPI`,
    },
  ])
  const last = parts.pop()
  return `${[sentEarlier(since), ...parts, ...(last ? [`and ${last}`] : [])].join(", ")}.`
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
