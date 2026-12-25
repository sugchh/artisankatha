import { BUSINESS } from "./business"
import { addCalendarDays, formatISTTime, istDate } from "./dates"
import { HOLDS_AN_HOUR, PAYMENT_HOLD_MINUTES } from "./payment-attempt"

// The limits on what one account can hold, order in cash and have sent back (ADR 0195), in the words a
// shopper reads. The numbers are the business record's (business.ts), and the backend counts by them.

const { online_pieces, unpaid_holds_a_day, payments_back_a_day, open_cash_orders } =
  BUSINESS.pay_limits

/** Whether a bag of this many pieces can be paid for online in one order. */
export function fitsOneOnlineOrder(pieces: number): boolean {
  return pieces <= online_pieces
}

export const ONLINE_PIECES_RULE = `An order paid online can have up to ${online_pieces} pieces.`

/** What a refused cash order says of the ones on their way, before what to do next. */
export const CASH_ORDERS_RULE = `Up to ${open_cash_orders} cash on delivery orders can be on their way to one account or mobile number.`

/**
 * Why paying online is closed to an account for now: a limit of a day, whose name is a refusal's code
 * too (errors.ts), or the pause after three unpaid holds in an hour (ADR 0137), which a press meets as
 * `rate_limited` with that reason.
 */
export const ONLINE_CLOSED_REASONS = [
  "unpaid_limit",
  "payments_back_limit",
  "holds_an_hour",
] as const
export type OnlineClosedReason = (typeof ONLINE_CLOSED_REASONS)[number]

/** What each of them says happened, in words that blame nobody. */
export const ONLINE_CLOSED: Readonly<Record<OnlineClosedReason, string>> = {
  unpaid_limit: `We can hold pieces for you ${unpaid_holds_a_day} times a day while you pay.`,
  payments_back_limit: `We've sent ${payments_back_a_day} payments back to you in the last day.`,
  holds_an_hour: `We can hold pieces for you ${HOLDS_AN_HOUR} times an hour while you pay.`,
}

/** Paying online closed to an account: why, and the instant it opens again, as an ISO time. */
export type OnlineClosed = Readonly<{ reason: OnlineClosedReason; opens_at: string }>

const MINUTE_MS = 60_000

/** An instant within the next day as a shopper reads it: "8:05 pm", or "9 am tomorrow", in India. */
export function opensAgain(instant: Date, now: Date): string {
  // A time with seconds is the next minute's: the one before would still be refused.
  const whole = new Date(Math.ceil(instant.getTime() / MINUTE_MS) * MINUTE_MS)
  const tomorrow = istDate(whole) === addCalendarDays(istDate(now), 1)
  return `${formatISTTime(whole)}${tomorrow ? " tomorrow" : ""}`
}

/**
 * Why paying online is closed, and from when the shopper can again; or that they can choose cash on
 * delivery now, where the caller knows that the bag can have it.
 */
export function onlineClosedSentence(
  { reason, opens_at }: OnlineClosed,
  now: Date,
  cashOffered = false
): string {
  const cash = cashOffered ? ", or choose cash on delivery now" : ""
  return `${ONLINE_CLOSED[reason]} You can pay online again from ${opensAgain(new Date(opens_at), now)}${cash}.`
}

const FINISH_OR_WAIT = "You have another payment open. Finish it, or try again"

/**
 * What a press is refused with while the account pays for another bag, such as on another device (ADR
 * 0204), where nobody can say until when. A hold is over after its minutes at the most.
 */
export const PAYMENT_OPEN = `${FINISH_OR_WAIT} in ${PAYMENT_HOLD_MINUTES} minutes.`

/** The same with the time: the end of that payment's hold, an ISO time. */
export function paymentOpenSentence(ends_at: string, now: Date): string {
  return `${FINISH_OR_WAIT} after ${opensAgain(new Date(ends_at), now)}.`
}
