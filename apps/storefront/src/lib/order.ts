import {
  BUSINESS,
  DELIVERY_DATE_TO_FOLLOW,
  ORDER_EMAIL_LINK_DAYS,
  ORDER_VIEW_TOKEN_HOURS,
  formatDay,
  formatDayRange,
  formatDayWithWeekday,
  formatINR,
  formatINRTakenOff,
  formatIndianMobile,
  istDate,
  lineWords,
  listInWords,
  orderNumber,
  paise,
  pieces,
  refundOwedSentence,
  refundPartsSentence,
  refundSinceSentence,
  returnLastDay,
  summaryRows,
  whatsAppHref,
  wontArrive,
  type IsoDate,
  type OrderStage,
  type OrderStep,
  type OrderStepState,
  type StageOfNoArrival,
  type OrderViewDTO,
  type OrderViewItemDTO,
  type OrderViewStepDTO,
  type PaymentProvider,
} from "@artisankatha/shared"

import type { SummaryRow } from "@/lib/delivery"
import { FREE_PICKUP_CLAUSE } from "@/lib/product"

// The order's words as its pages show them (ADR 0101, ADR 0136, ADR 0141): the timeline's steps,
// each with the day it was done or the days it is expected, and once the parcel is booked, the
// courier's tracking page, the AWB and the courier's last scan on the way; the line under the
// order's number on the confirmation and on an order's page; the cash-on-delivery panel before and
// after the phone confirmation; a line's words; the sums, with the total named as the order stands
// and each refund under it; where the order stands, its card on Your orders, the next step, the
// invoice's line and how to ask for a cancellation or a return. The pages render what this module
// decides. The order view answers each step's state and days, so this module only writes them in
// the store's words.

/**
 * The parcel's way, on the step that carries it: the courier's tracking page, the AWB written out,
 * and the courier's last scan with its day, or null before the first scan.
 */
export type TrackingView = Readonly<{ url: string; awb: string; courierStatus: string | null }>

/**
 * A step of the timeline, written: its name, the day or days beside it, its state, and on the way
 * the parcel's tracking once it is booked. The payment-confirming tracker's steps carry none.
 */
export type TimelineStepView = Readonly<{
  key: string
  name: string
  detail: string | null
  state: OrderStepState
  tracking?: TrackingView | null
}>

const STEP_NAMES: Record<OrderStep, string> = {
  placed: "Placed",
  confirmed: "Confirmed with you",
  packed: "Packed",
  shipped: "On its way",
  delivered: "At your door",
}

/** What a step still to come says: how the call comes, or the day or days the promise expects it. */
function expectedWords(step: OrderStep, expected: OrderViewStepDTO["expected"]): string | null {
  if (step === "confirmed") return "By phone or WhatsApp, before we pack"
  if (!expected) return null
  switch (step) {
    case "packed":
      return `By ${formatDayWithWeekday(expected.from)}`
    case "shipped":
      return `Leaves by ${formatDayWithWeekday(expected.from)}`
    case "delivered":
      return `Expected ${formatDayRange(expected.from, expected.to)}`
    default:
      // Placed is done from the moment the order exists.
      return null
  }
}

/** How each way of paying is said in the line under the order's number. */
const PAID_WORDS: Record<PaymentProvider, string> = {
  razorpay: "paid online",
  cod: "cash on delivery",
}

/** The cash the courier collects, at the door's step of a cash order: to pay, then paid. */
function cashAtDoor(order: OrderViewDTO, state: OrderStepState): string {
  const total = formatINR(order.totals.total_paise)
  return state === "done" ? `Paid ${total} in cash.` : `Pay ${total} in cash at the door.`
}

/**
 * The courier's last scan as its label words it, in sentence case, with the IST day of the scan:
 * "In transit, Tuesday 6 October".
 */
function courierStatusWords(scan: Readonly<{ label: string; at: string }>): string {
  const words = scan.label.replace(/_/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}, ${formatDayWithWeekday(istDate(new Date(scan.at)))}`
}

/** The parcel's way from the moment Create shipment books it, or null until then. */
function trackingOf(order: OrderViewDTO): TrackingView | null {
  const { parcel } = order
  if (!parcel) return null
  return {
    url: parcel.tracking_url,
    awb: `AWB ${parcel.awb}`,
    courierStatus: parcel.last_status ? courierStatusWords(parcel.last_status) : null,
  }
}

/**
 * The timeline's steps: a done step shows its day, the phone confirmation how the call comes, and
 * the rest the day or days the promise expects them, or nothing without a promise. A cash order's
 * last step adds the cash for the courier, or once done the cash paid. A made-to-order piece is
 * made before it is packed. On its way carries the parcel's tracking once the parcel is booked.
 */
export function timelineSteps(order: OrderViewDTO): TimelineStepView[] {
  const madeToOrder = order.items.some((item) => item.made_to_order)
  const tracking = trackingOf(order)
  return order.steps.map(({ step, state, done_on, expected }) => {
    const when = done_on ? formatDayWithWeekday(done_on) : expectedWords(step, expected)
    const cash =
      step === "delivered" && order.payment_method === "cod" ? cashAtDoor(order, state) : null
    return {
      key: step,
      name: step === "packed" && madeToOrder ? "Made and packed" : STEP_NAMES[step],
      detail: when && cash ? `${when}. ${cash}` : (when ?? cash),
      state,
      tracking: step === "shipped" ? tracking : null,
    }
  })
}

/** The timeline's steps, and none once the order won't arrive, since the rest will not happen. */
export function everySteps(order: OrderViewDTO): TimelineStepView[] | null {
  return wontArrive(order.stage) ? null : timelineSteps(order)
}

/** Every line's pieces, counted. */
function pieceCount(order: OrderViewDTO): number {
  return order.items.reduce((sum, item) => sum + item.quantity, 0)
}

/** The order's pieces and its total: "3 pieces, ₹4,912.63". */
function piecesAndTotal(order: OrderViewDTO): string {
  return `${pieces(pieceCount(order))}, ${formatINR(order.totals.total_paise)}`
}

/** The days the promise frozen on the order says it reaches the buyer, or null without one. */
function deliveryWindow(order: OrderViewDTO): string | null {
  const { promise } = order
  return promise ? formatDayRange(promise.window_start, promise.window_end) : null
}

// A line's words under its title on the confirmation are the shared ones, which the order emails
// write too: its option, how many pieces, made to order, what is included.
export { lineWords }

/** A listing's note of what the buyer does not receive: a sentence ending "not included". */
const NOT_INCLUDED = /not included\.$/i

/**
 * A line's words on an order's page: as the confirmation's, without the listing's "not included"
 * notes, which describe its photograph rather than the order. One included entry may hold several
 * sentences ("One saree. Blouse piece not included."), so the notes go sentence by sentence.
 */
export function orderLineWords(item: OrderViewItemDTO): string {
  const kept = item.included.flatMap((entry) => {
    const sentences = entry.split(/(?<=\.)\s+/).filter((sentence) => !NOT_INCLUDED.test(sentence))
    return sentences.length === 0 ? [] : [sentences.join(" ")]
  })
  return lineWords({ ...item, included: kept })
}

/** Why a parcel comes back, in the owner's words (ADR 0206). */
const NOT_DELIVERED = "The courier couldn't deliver your parcel."

/**
 * The line under the order's number: what was ordered, how it was paid, and when it arrives; or that
 * it won't.
 */
export function orderLead(order: OrderViewDTO): string {
  if (order.stage === "cancelled") return "This order is cancelled."
  if (wontArrive(order.stage)) return `${stageView(order).words}. ${NOT_DELIVERED}`
  const days = deliveryWindow(order)
  const arrives = days ? `, reaching you ${days}` : ""
  return `${piecesAndTotal(order)}, ${PAID_WORDS[order.payment_method]}${arrives}.`
}

/** How long the empty bag names the shopper's last order, from when it was placed (ADR 0203). */
const LAST_ORDER_MS = 24 * 60 * 60 * 1000

/**
 * What the empty bag says of the shopper's last order, or null once its day is over, and for an order that
 * won't reach its shopper, whose own page and emails say what became of it.
 */
export function lastOrderSentence(order: OrderViewDTO, now: Date): string | null {
  const isOver = now.getTime() - Date.parse(order.placed_at) >= LAST_ORDER_MS
  if (isOver || wontArrive(order.stage)) return null
  return `Your last order, ${orderNumber(order.display_id)}, is placed.`
}

/** The cash-on-delivery panel under the head. */
export type CodCallout = Readonly<{ confirmed: boolean; title: string; body: string }>

/**
 * Before the phone confirmation: one quick call first, on the number the shopper gave, and the
 * parcel leaves once they have said yes. After it: thanks, with the day it was recorded, and the
 * cash to keep ready. Nothing for an order paid online, or once the order won't arrive.
 */
export function codCallout(order: OrderViewDTO): CodCallout | null {
  if (order.payment_method !== "cod" || wontArrive(order.stage)) return null
  if (order.cod_confirmed_at) {
    return {
      confirmed: true,
      title: `Thanks for confirming on ${formatDay(istDate(new Date(order.cod_confirmed_at)))}.`,
      body: `Keep ${formatINR(order.totals.total_paise)} ready for the courier.`,
    }
  }
  return {
    confirmed: false,
    title: "One quick call first",
    body: `We'll call or WhatsApp ${formatIndianMobile(order.address.phone)} to confirm this order. Your parcel leaves once you've said yes.`,
  }
}

/** The sums: the rows above the total, the total named, each refund under it, and what is owed. */
type OrderSumsView = Readonly<{
  rows: readonly SummaryRow[]
  total: SummaryRow
  refunds: readonly SummaryRow[]
  owed: string | null
}>

/**
 * The order's sums: Subtotal, a promotion's Discount and Delivery; the total, what the buyer was
 * charged, named by totalWords; then each refund on its own line under it, the oldest first,
 * "Refund started 31 October" with "−₹100", so a refund never lowers the total nor reads as a
 * discount; and what an order that won't arrive owes.
 */
export function orderSums(order: OrderViewDTO): OrderSumsView {
  const { label, owed } = totalWords(order)
  return {
    rows: summaryRows(order.totals),
    total: { label, amount: formatINR(order.totals.total_paise) },
    refunds: order.refunds.map((refund) => ({
      label: `Refund started ${formatDay(refund.started_on)}`,
      amount: formatINRTakenOff(refund.amount_paise),
    })),
    owed,
  }
}

/** How long a refund to the account the buyer paid from takes to arrive. */
const REFUND_WORKING_DAYS = "5 to 7 working days"

/** The total, named, and what is owed under the sums: nothing while the order can arrive. */
type TotalWords = Readonly<{ label: string; owed: string | null }>

/**
 * The total, named by where the order stands as well as how it is paid: what was paid online;
 * what the courier collects until the parcel arrives, and the cash paid once it has. Once
 * cancelled, the total is named so, with nothing to pay for cash on delivery, and for an online
 * payment the refund of all of it, which Medusa's Cancel order starts through Razorpay. While part
 * of it hasn't started, as when Razorpay refused it, that is said instead (ADR 0191). So is what
 * was marked as paid, and goes back by UPI, and what had gone back before (ADR 0205). A parcel that
 * comes back ends the order the same way, but its refund is the operator's to start (ADR 0206).
 */
export function totalWords(order: OrderViewDTO): TotalWords {
  const cod = order.payment_method === "cod"
  if (order.stage === "returning" || order.stage === "returned") {
    return {
      label: "Total, cancelled",
      owed: cod ? "You have nothing to pay." : returnedRefundWords(order),
    }
  }
  if (order.stage === "cancelled") {
    return { label: "Total, cancelled", owed: cancelledRefundWords(order) }
  }
  if (!cod) return { label: "Total paid", owed: null }
  if (order.stage === "delivered") return { label: "Paid in cash", owed: null }
  return { label: "Pay on delivery", owed: null }
}

/**
 * What becomes of a cancelled order's money. What had gone back before the cancellation is named apart
 * from what goes back now (ADR 0205).
 */
function cancelledRefundWords(order: OrderViewDTO): string {
  const { payment_method, refund_earlier_paise: earlier, refund_by_upi_paise: by_upi } = order
  const paid = order.totals.total_paise
  const started = paise(
    order.refunds.reduce((sum, one) => sum + (one.by_upi ? 0 : one.amount_paise), 0)
  )
  const owed = order.refund_owed_paise ?? paise(0)
  if (earlier) {
    const since = { paid, earlier, started, owed, by_upi: by_upi ?? paise(0) }
    return refundSinceSentence(payment_method, since)
  }
  if (by_upi !== undefined) return refundPartsSentence(payment_method, { started, owed, by_upi })
  if (owed > 0) return refundOwedSentence(payment_method, { started, owed })
  return payment_method === "cod"
    ? "Nothing to pay."
    : `We've started a refund of everything you paid, ${formatINR(paid)}, back to the account you paid from. It should reach you within ${REFUND_WORKING_DAYS} of the cancellation.`
}

/**
 * Where the refund of an order paid online stands once its parcel comes back: what is still to go back
 * of the payment, then that all of it has started. Nothing when nothing was paid.
 */
function returnedRefundWords({ refund_owed_paise, refunds }: OrderViewDTO): string | null {
  if (refund_owed_paise) {
    return `We'll refund ${formatINR(refund_owed_paise)} to the account you paid from.`
  }
  const started = refunds.reduce((sum, one) => sum + (one.by_upi ? 0 : one.amount_paise), 0)
  if (started === 0) return null
  return `We've started a refund of ${formatINR(paise(started))} back to the account you paid from. It should reach you within ${REFUND_WORKING_DAYS}.`
}

/**
 * Where the order stands (CONTEXT.md, "Order stage"): its word, and the name of its icon, which the
 * page draws.
 */
export type StageView = Readonly<{
  words: string
  icon: "clock" | "check" | "truck" | "circle-check" | "ban"
}>

const STAGES: Record<OrderStage, StageView> = {
  placed: { words: "Placed", icon: "clock" },
  packed: { words: "Packed", icon: "check" },
  shipped: { words: "On its way", icon: "truck" },
  delivered: { words: "Delivered", icon: "circle-check" },
  returning: { words: "Coming back to us", icon: "truck" },
  returned: { words: "Came back to us", icon: "ban" },
  cancelled: { words: "Cancelled", icon: "ban" },
}

/** Where the order stands, its word and icon. */
export function stageView(order: OrderViewDTO): StageView {
  return STAGES[order.stage]
}

/** The day a step was done, or null while it isn't. */
function dayDone(order: OrderViewDTO, step: OrderStep): IsoDate | null {
  return order.steps.find((candidate) => candidate.step === step)?.done_on ?? null
}

/** The day the order was placed, with its weekday, in IST: "Saturday 3 October". */
function placedDay(order: OrderViewDTO): string {
  return formatDayWithWeekday(istDate(new Date(order.placed_at)))
}

/**
 * An order's card on Your orders: its pieces and total, its stage's icon with where it stands, and
 * its first piece with the day it was placed.
 */
export type OrderRowWords = Readonly<{
  count: string
  icon: StageView["icon"]
  standing: string
  first: string
}>

/**
 * An order on Your orders (DESIGN.md "The account's orders"): "3 pieces, ₹4,912.63" beside its
 * number; where it stands in one sentence, the stage's word with the day it was delivered or, until
 * then, the days the promise frozen on it says it reaches; and its first piece's title with how
 * many more, counted in pieces so they add up with the count, and the day it was placed. The tag of
 * pieces to review comes with the reviews (slice 73).
 */
export function orderRowWords(order: OrderViewDTO): OrderRowWords {
  const more = pieceCount(order) - 1
  return {
    count: piecesAndTotal(order),
    icon: stageView(order).icon,
    standing: standingWords(order),
    first: `${order.items[0]!.title}${more > 0 ? ` and ${more} more` : ""}, placed ${placedDay(order)}.`,
  }
}

/**
 * Where an order stands, in one sentence of its card; the word of one that won't arrive, or of one
 * without its day or days, alone.
 */
function standingWords(order: OrderViewDTO): string {
  const { words } = stageView(order)
  const delivered = dayDone(order, "delivered")
  if (order.stage === "delivered" && delivered) {
    return `${words} on ${formatDayWithWeekday(delivered)}.`
  }
  const days = deliveryWindow(order)
  if (wontArrive(order.stage) || order.stage === "delivered" || !days) return `${words}.`
  return `${words}, reaching you ${days}.`
}

/**
 * The line under the number on an order's page: the day it was placed, how it is paid, its pieces
 * and its total.
 */
export function orderPlacedLine(order: OrderViewDTO): string {
  return `Placed ${placedDay(order)}, ${PAID_WORDS[order.payment_method]}. ${piecesAndTotal(order)}.`
}

/**
 * The Invoice card's line: once issued, its number, day and standing; until then, when it comes,
 * or why a cancelled order has none (ADR 0140).
 */
export function invoiceWords(order: OrderViewDTO): Readonly<{ line: string; issued: boolean }> {
  const { invoice } = order
  if (!invoice) {
    const line =
      order.stage === "cancelled"
        ? "No invoice: the order was cancelled before it was packed."
        : "We'll issue it when we pack your order."
    return { line, issued: false }
  }
  const issued = `${invoice.number}, issued on ${formatDay(istDate(new Date(invoice.issued_at)))}`
  return {
    line: invoice.status === "cancelled" ? `${issued}, cancelled.` : `${issued}.`,
    issued: true,
  }
}

// A download the backend failed to serve comes back to the order's page with `invoice=failed` in
// its address, and the Invoice card says so over Download invoice (ADR 0140). A refusal comes back
// with no query: the card already says where the invoice stands.
const INVOICE_FAILED = "failed"

/** The order's page saying its invoice's download failed. */
export const invoiceFailedPath = (orderPage: string) => `${orderPage}?invoice=${INVOICE_FAILED}`

/** Whether the order page's address says its invoice's download failed. */
export function invoiceFailedIn(
  query: Readonly<Record<string, string | string[] | undefined>>
): boolean {
  const value = query.invoice
  return (Array.isArray(value) ? value[0] : value) === INVOICE_FAILED
}

// The order link (ADR 0145): an order email's link names the order with a token, which its
// exchange moves into the order cookie for the order link's page to read.

// An order link's token: its payload and its signature in base64url, a dot between.
const ORDER_LINK_TOKEN = /^[\w-]+\.[\w-]+$/

/** Whether a text can be an order link's token. No "/", "?" or ".." fits in one. */
export function isOrderLinkToken(text: string): boolean {
  return ORDER_LINK_TOKEN.test(text)
}

/**
 * The order cookie for a site's address: its name, and the flags a browser keeps it under. It holds
 * the token of the order link the shopper opened, for a day, and httpOnly, so no script reads it.
 */
export function orderCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_order" : "ak_order",
    options: {
      httpOnly: true,
      sameSite: "lax",
      secure: https,
      path: "/",
      maxAge: ORDER_VIEW_TOKEN_HOURS * 60 * 60,
    },
  } as const
}

/** The order link's page. */
export const ORDER_LINK_PAGE = "/order/view"

/** The order link page's Download invoice. */
export const ORDER_LINK_INVOICE = `${ORDER_LINK_PAGE}/invoice`

/**
 * The order notes that name the order's link (DESIGN.md "Order note"): the confirmation's, and the
 * order link page's.
 */
export const ORDER_LINK_NOTES = {
  confirmation: {
    title: "Come back to this order any time",
    body: `It's always in Your orders. The confirmation email carries a link to this order. It works for ${ORDER_EMAIL_LINK_DAYS} days.`,
  },
  link: {
    title: `This link works for ${ORDER_EMAIL_LINK_DAYS} days from your latest email`,
    body: "Every email about this order carries a fresh link to this page.",
  },
} as const

/** What the order link's page says to a visitor without its cookie: where to find the order. */
export const ORDER_LINK_RUN_OUT =
  "This link has run out, or it was opened in another browser. Open the link in the newest email about your order, or sign in to see it in Your orders."

/**
 * Over the address, while a placed order has no delivery promise: the email that will bring its
 * days.
 */
export function deliveryDateNote(order: OrderViewDTO): string | null {
  return order.promise === null && order.stage === "placed" ? DELIVERY_DATE_TO_FOLLOW : null
}

/**
 * The stall's WhatsApp with the order's number written in, as every way to write about an order
 * opens it.
 */
export function orderWhatsAppHref(displayId: number): string {
  return `${whatsAppHref(BUSINESS.support.whatsapp)}?text=${encodeURIComponent(`Order ${orderNumber(displayId)}: `)}`
}

/** The business record's rule for a cancellation, while the order can still be cancelled. */
const CANCEL_RULE = `You can cancel ${BUSINESS.cancellation_rule}`

/**
 * How to ask for a cancellation, by the stage: the business record's rule until the order is
 * packed.
 */
const CANCEL_WORDS: Record<Exclude<OrderStage, StageOfNoArrival>, string> = {
  placed: `${CANCEL_RULE}.`,
  packed: "It's packed, so you can't cancel it now.",
  shipped: "It's packed and on its way, so you can't cancel it now.",
  delivered: "It's delivered, so you can't cancel it now.",
}

/** The pieces that can't come back for a change of mind, named; nothing when every piece can. */
function notReturnableWords(items: readonly OrderViewItemDTO[]): string | null {
  const kept = items.filter((item) => !item.returnable)
  if (kept.length === 0) return null
  const made = kept.filter((item) => item.made_to_order).map((item) => item.title)
  const listed = kept.filter((item) => !item.made_to_order).map((item) => item.title)
  const plural = (names: string[]) => names.length > 1
  return [
    made.length === 0
      ? null
      : `${listInWords(made)} ${plural(made) ? "were" : "was"} made to order for you, so ${plural(made) ? "they" : "it"} can't come back for a change of mind.`,
    listed.length === 0
      ? null
      : `${listInWords(listed)} can't come back for a change of mind, as ${plural(listed) ? "their pages" : "its page"} said.`,
  ]
    .filter((line) => line !== null)
    .join(" ")
}

/**
 * A delivered order's return rule: a change-of-mind return within the window counted from the day
 * it was delivered, the pieces that never come back named, and once the window has closed, a word
 * about a piece that arrived wrong.
 */
function deliveredRule(order: OrderViewDTO, delivered: IsoDate, today: IsoDate): string {
  const { returns } = BUSINESS
  const until = returnLastDay(delivered, returns)
  if (today > until) {
    return `The ${returns.window_days} days for a change-of-mind return have passed. If a piece arrived damaged or isn't what you ordered, write to us all the same.`
  }
  const open = order.items.some((item) => item.returnable)
    ? `You can ask to return a piece until ${formatDayWithWeekday(until)}${FREE_PICKUP_CLAUSE}.`
    : null
  return [open, notReturnableWords(order.items)].filter((part) => part !== null).join(" ")
}

/**
 * The confirmation's "What happens next", only while the order can still be cancelled: the email
 * when it leaves, then the cancellation rule with the return after delivery, and how to write. Null
 * once it is packed or cancelled, when the page's head and timeline say where it stands.
 */
export function whatHappensNext(order: OrderViewDTO): readonly string[] | null {
  if (order.stage !== "placed") return null
  return [
    "We pack your order and email you when it's on its way, with the courier's tracking link.",
    `${CANCEL_RULE}, or ask for a return once it arrives. Write to us with order number ${orderNumber(order.display_id)}. We're here ${BUSINESS.support.hours}.`,
  ]
}

/** The help section's words: the rules as the order stands, and how to write. */
type HelpWords = Readonly<{ rules: readonly string[]; write: string }>

/**
 * How to ask for a cancellation or a return, as the end of an order's page says it: a cancellation
 * until the order is packed, then a return after delivery, the pieces that never come back named.
 * Once delivered, the return rule only while the next step asks for `toReview` pieces' reviews
 * (slice 73), and nothing while the next step states it, so the page says each rule once. `today`
 * is the IST date the page renders on.
 */
export function helpWords(order: OrderViewDTO, today: IsoDate, toReview = 0): HelpWords {
  const { support, returns } = BUSINESS
  const number = orderNumber(order.display_id)
  const { stage } = order
  if (wontArrive(stage)) {
    return {
      rules: [],
      write: `Message us with order number ${number} if anything is unclear. We're here ${support.hours}.`,
    }
  }
  const write = `Message us with order number ${number}. We're here ${support.hours}.`
  const delivered = dayDone(order, "delivered")
  if (delivered) {
    return { rules: toReview > 0 ? [deliveredRule(order, delivered, today)] : [], write }
  }
  const after = order.items.some((item) => item.returnable)
    ? `After delivery, you can return a piece within ${returns.window_days} days${FREE_PICKUP_CLAUSE}.`
    : null
  const kept = notReturnableWords(order.items)
  return {
    rules: [CANCEL_WORDS[stage], [after, kept].filter((part) => part !== null).join(" ")],
    write,
  }
}

/** The anchor of an order's pieces on its page, where "Review your pieces" goes. */
export const ORDER_PIECES_ID = "what-you-ordered"

/**
 * The next step's one action: its words, and where it goes, the courier's own page in a new tab.
 */
export type NextStepAction = Readonly<{ words: string; href: string; external: boolean }>

/**
 * The next step (CONTEXT.md, "Next step"): the stage's icon, a title, a line or two, and at most
 * one action.
 */
export type NextStepView = Readonly<{
  icon: StageView["icon"]
  title: string
  body: string | null
  action: NextStepAction | null
}>

/**
 * The card at the head of an order's page (DESIGN.md "An order's page"): where the order stands
 * and the one thing its buyer can do now, the first that fits. A cancelled order says what is owed
 * and to write if the buyer didn't ask for it. One whose parcel comes back says why, and what
 * becomes of its money, whatever a scan had said of a delivery. A delivered one says its day, and
 * while `toReview` pieces wait for a review (slice 73) asks how they turned out, with "Review your
 * pieces"; otherwise the return rule, which the help section then leaves out. Until then: the phone
 * confirmation while a cash order waits for it; once the courier's tracking page exists, "Track the
 * parcel"; otherwise the stage's word alone. The window is the promise
 * frozen on the order, and a cash order not yet delivered ends with the cash for the door. `today`
 * is the IST date the page renders on.
 */
export function nextStep(order: OrderViewDTO, today: IsoDate, toReview = 0): NextStepView {
  const { icon, words } = stageView(order)
  const step = (
    title: string,
    sentences: readonly (string | null)[],
    action: NextStepAction | null = null
  ): NextStepView => ({
    icon,
    title,
    body: sentences.filter((sentence) => sentence).join(" ") || null,
    action,
  })
  if (order.stage === "cancelled") {
    return step("Cancelled", [
      totalWords(order).owed,
      `If you didn't ask for this, message us with order number ${orderNumber(order.display_id)}.`,
    ])
  }
  if (wontArrive(order.stage)) return step(words, [NOT_DELIVERED, totalWords(order).owed])
  const delivered = dayDone(order, "delivered")
  if (delivered) {
    const title = `Delivered ${formatDay(delivered)}`
    return toReview > 0
      ? step(title, [`How did they turn out? ${pieces(toReview)} waiting for your review.`], {
          words: "Review your pieces",
          href: `#${ORDER_PIECES_ID}`,
          external: false,
        })
      : step(title, [deliveredRule(order, delivered, today)])
  }
  const days = deliveryWindow(order)
  const cash = order.payment_method === "cod" ? cashAtDoor(order, "upcoming") : null
  if (order.payment_method === "cod" && !order.cod_confirmed_at) {
    return step("We'll call to confirm", [
      `We'll call or WhatsApp ${formatIndianMobile(order.address.phone)} before we pack.`,
      days && `It reaches you ${days}.`,
      cash,
    ])
  }
  const reaching = days && `Reaching you ${days}.`
  if (order.parcel) {
    return step(words, [reaching, cash], {
      words: "Track the parcel",
      href: order.parcel.tracking_url,
      external: true,
    })
  }
  return step(words, [reaching, cash])
}
