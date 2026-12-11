import {
  formatDay,
  formatDayRange,
  formatDayWithWeekday,
  formatINR,
  formatINRTakenOff,
  formatIndianMobile,
  istDate,
  summaryRows,
  type OrderStep,
  type OrderStepState,
  type OrderViewDTO,
  type OrderViewItemDTO,
  type OrderViewStepDTO,
  type PaymentProvider,
} from "@artisankatha/shared"

import { pieces } from "@/lib/copy"
import type { SummaryRow } from "@/lib/delivery"

// The order's words as its page shows them (ADR 0101): the timeline's steps, each with the day it
// was done or the days it is expected; the line under the
// order's number; the cash-on-delivery panel before and after the phone confirmation; a line's
// words; and the sums, with the total named as the order stands and each refund under it. The
// page renders what this module decides. The order view answers each step's state and days, so
// this module only writes them in the store's words. The order link's page and the account's
// (slices 68 and 56) bring their own words: the next step, the help section and the invoice.

/** A step of the timeline, written: its name, the day or days beside it, and its state. */
export type TimelineStepView = Readonly<{
  key: string
  name: string
  detail: string | null
  state: OrderStepState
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
 * The timeline's steps: a done step shows its day, the phone confirmation how the call comes, and
 * the rest the day or days the promise expects them, or nothing without a promise. A cash order's
 * last step adds the cash for the courier, or once done the cash paid. A made-to-order piece is
 * made before it is packed. The parcel's tracking on the way comes with Create shipment (slice 65).
 */
export function timelineSteps(order: OrderViewDTO): TimelineStepView[] {
  const madeToOrder = order.items.some((item) => item.made_to_order)
  return order.steps.map(({ step, state, done_on, expected }) => {
    const when = done_on ? formatDayWithWeekday(done_on) : expectedWords(step, expected)
    const cash =
      step === "delivered" && order.payment_method === "cod" ? cashAtDoor(order, state) : null
    return {
      key: step,
      name: step === "packed" && madeToOrder ? "Made and packed" : STEP_NAMES[step],
      detail: when && cash ? `${when}. ${cash}` : (when ?? cash),
      state,
    }
  })
}

/** The timeline's steps, and none once the order is cancelled, since they will not happen. */
export function everySteps(order: OrderViewDTO): TimelineStepView[] | null {
  return order.stage === "cancelled" ? null : timelineSteps(order)
}

/** The order's pieces and its total: "3 pieces, ₹4,912.63". */
function piecesAndTotal(order: OrderViewDTO): string {
  const count = order.items.reduce((sum, item) => sum + item.quantity, 0)
  return `${pieces(count)}, ${formatINR(order.totals.total_paise)}`
}

/** The days the promise frozen on the order says it reaches the buyer, or null without one. */
function deliveryWindow(order: OrderViewDTO): string | null {
  const { promise } = order
  return promise ? formatDayRange(promise.window_start, promise.window_end) : null
}

/** A line's words under its title: its option, how many pieces, made to order, what is included. */
export function lineWords(item: OrderViewItemDTO): string {
  const option = item.option ? `${item.option}. ` : ""
  const made = item.made_to_order ? ", made to order" : ""
  return [`${option}${pieces(item.quantity)}${made}.`, ...item.included].join(" ")
}

/** The line under the order's number: what was ordered, how it was paid, and when it arrives. */
export function orderLead(order: OrderViewDTO): string {
  if (order.stage === "cancelled") return "This order is cancelled."
  const days = deliveryWindow(order)
  const arrives = days ? `, reaching you ${days}` : ""
  return `${piecesAndTotal(order)}, ${PAID_WORDS[order.payment_method]}${arrives}.`
}

/** The cash-on-delivery panel under the head. */
export type CodCallout = Readonly<{ confirmed: boolean; title: string; body: string }>

/**
 * Before the phone confirmation: one quick call first, on the number the shopper gave, and the
 * parcel leaves once they have said yes. After it: thanks, with the day it was recorded, and the
 * cash to keep ready. Nothing for an order paid online, or once the order is cancelled.
 */
export function codCallout(order: OrderViewDTO): CodCallout | null {
  if (order.payment_method !== "cod" || order.stage === "cancelled") return null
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
 * discount; and what a cancelled order owes.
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

/** The total, named, and what is owed under the sums: nothing until the order is cancelled. */
type TotalWords = Readonly<{ label: string; owed: string | null }>

/**
 * The total, named by where the order stands as well as how it is paid: what was paid online;
 * what the courier collects until the parcel arrives, and the cash paid once it has. Once
 * cancelled, the total is named so, with nothing to pay for cash on delivery, and for an online
 * payment the refund of all of it, which Medusa's Cancel order starts through Razorpay.
 */
export function totalWords(order: OrderViewDTO): TotalWords {
  const cod = order.payment_method === "cod"
  if (order.stage === "cancelled") {
    return {
      label: "Total, cancelled",
      owed: cod
        ? "Nothing to pay."
        : `We've started a refund of everything you paid, ${formatINR(order.totals.total_paise)}, back to the account you paid from. It should reach you within ${REFUND_WORKING_DAYS} of the cancellation.`,
    }
  }
  if (!cod) return { label: "Total paid", owed: null }
  if (order.stage === "delivered") return { label: "Paid in cash", owed: null }
  return { label: "Pay on delivery", owed: null }
}
