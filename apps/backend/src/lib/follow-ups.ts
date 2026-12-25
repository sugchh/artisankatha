import { readOrderMeta } from "@artisankatha/shared"
import { RefundStatus } from "@medusajs/framework/utils"

import type { PaymentAttemptRow } from "../modules/checkout/attempt"
import { correctionsMissing, type OrderTaxes } from "../modules/invoicing/corrections"
import { cashNotRecorded, onlineNotRecorded, type CashOrder, type CashPayment } from "./cash-owed"
import { emailKey, type FollowUpEmail } from "./email-keys"
import { hasAccount, payingPayments } from "./order-view"
import { wentAfter } from "./refunds-owed"
import type { EmailRow } from "./send-email"

// The rule of the follow-up job (ADR 0164, ADR 0168): what the orders of the last 3 days are still
// owed, from their rows and the clock alone. The run (finish-follow-ups.ts) reads the rows, asks
// this, and does what it answers.
//
// Each thing that happened owes its own emails: an order placed, shipped or cancelled, a refund
// made, and the refund of a payment that couldn't become an order. Medusa's row for an email, under
// its key, says how it went. One with no row was never announced, or its backend died before the
// send, and one left `pending` died in the middle of it: both are due once they are 10 minutes late,
// past an ordinary send. One that failed is the event bus's to try again first (lib/tries.ts), so it
// is due 3 hours on. Then each is tried once an hour until its 3 days end. The attempt's
// `follow_up_failed_at` keeps when the job last failed at an email of this order: an email that
// fails before it has a row, such as one of an order that can't be read, leaves no other trace, and
// would be tried and reported at every run.
//
// An order that owes no email is never tried, since its function would log a warning each time:
// notifications off, no account, or a parcel with no tracking page. The emails' functions check the
// same things for themselves (order-notifications.ts, payment-notifications.ts), so a check that
// changes in one place changes in both. Two are the job's own, both of the shipped email: none for a
// parcel that the operator marked as shipped, and none for one that has been delivered. None goes for one
// that comes back either, which its function checks too (ADR 0206).
//
// A credit note or a cancelled invoice that is missing, and a delivered order's cash that nothing
// records as paid, keep no row that tells "never announced" from "being tried again", so both wait
// the 3 hours of a failed email, and take the same hour between tries. What is missing is read by the
// rules their own functions go by (modules/invoicing/corrections.ts, cash-owed.ts), so an order whose
// documents and cash are in order is never touched.
//
// A payment online that was captured and that its order doesn't record waits 10 minutes from its own
// capture. No event tries that one, so the wait is only for whoever took the payment to finish
// writing. The order has its payment, so it isn't half made, and nothing else would tell of it.
//
// Only an order that its payment attempt names is followed, and only once it has its payment. The
// others are half made (`CONTEXT.md`): the backend died as it made them, and the operator hears of
// each from 10 minutes on, once an hour, until it is repaired, cancelled or 3 days old. An order
// made in Admin names no attempt, and is left alone.
//
// An order with its payment and a piece that nothing keeps for it is half made too (ADR 0193): the
// piece can be sold to somebody else. The operator hears of it the same way, and its confirmation and
// alert wait until its pieces are reserved. Everything else of it is followed as any order's is.

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

/** How far back the job looks from each thing that happened. */
export const LOOK_BACK_MS = 3 * 24 * HOUR_MS
/** How late an email with no row, or left `pending`, has to be, and a payment online. */
const LATE_MS = 10 * MINUTE_MS
/** How late the rest has to be: the event's own tries are over after 127 minutes. */
const FAILED_LATE_MS = 3 * HOUR_MS
/**
 * How long the job leaves what it failed at: an hour, less a little, since a run can start a moment
 * sooner after its five minutes than the one before it did.
 */
const TRY_AGAIN_MS = HOUR_MS - 2 * MINUTE_MS

type Instant = Date | string
/** A list as Query answers it, which may hold gaps. */
type Rows<Row> = readonly (Row | null)[] | null
type Customer = Readonly<{ email?: string | null; has_account?: boolean | null }> | null

/** A refund as the rule reads it. Its last change says when it went. */
type FollowUpRefund = Readonly<{
  id: string
  status: string
  created_at: Instant
  updated_at?: Instant
}>

/** A payment as the rule reads it. */
type FollowUpPayment = Omit<CashPayment, "refunds"> & Readonly<{ refunds?: Rows<FollowUpRefund> }>

/** A parcel of an order as the rule reads it. */
export type FollowUpParcel = Readonly<{
  id: string
  /** What its provider keeps of it, with its AWB. */
  data?: unknown
  shipped_at?: Instant | null
  delivered_at?: Instant | null
  /** The operator who marked it as shipped in Admin. A courier's scan leaves it empty. */
  marked_shipped_by?: string | null
  /** Whether the courier is bringing it back, or has (`wayBackOf`, modules/logistics/tracking.ts). */
  comes_back?: boolean
  labels?: Rows<Readonly<{ tracking_number?: string | null; tracking_url?: string | null }>>
}>

/** An order as the rule reads it. */
export type FollowUpOrder = CashOrder<FollowUpPayment> &
  Readonly<{
    id: string
    status: string
    created_at: Instant
    /** Whether something of it is left to send that isn't reserved (lib/unreserved.ts). */
    unreserved?: boolean
    canceled_at?: Instant | null
    metadata?: Record<string, unknown> | null
    no_notification?: boolean | null
    customer?: Customer
    fulfillments?: Rows<FollowUpParcel>
  }>

/** A payment attempt as the rule reads it. */
export type FollowUpAttempt = Pick<
  PaymentAttemptRow,
  "id" | "cart_id" | "status" | "order_id" | "refund_taken_at" | "follow_up_failed_at"
>

/** What the rule reads. */
export type FollowUpRows = Readonly<{
  orders: readonly FollowUpOrder[]
  /** The attempts those orders name, and those whose refund Razorpay took. */
  attempts: readonly FollowUpAttempt[]
  /** The carts of the attempts whose refund Razorpay took. */
  carts: readonly Readonly<{ id: string; customer?: Customer }>[]
  /** The tax documents of the orders that were cancelled, refunded or returned. */
  taxes: readonly OrderTaxes[]
  /** Medusa's rows for these emails (`emailKeysOf`). */
  emails: readonly EmailRow[]
  /** When the job last reported each half-made order (`halfMadeIn`). */
  reports: readonly HalfMadeReport[]
  /** Whether the store has an inbox for the operator's alert. */
  alerts: boolean
}>

export type OwedEmail = Readonly<{
  email: FollowUpEmail
  /** Its key, which says which email it is. */
  key: string
  /**
   * The record its function reads: the order, the fulfilment, the payment attempt, or, for a
   * refund's email, the payment it is a refund of.
   */
  record_id: string
}>

/** What is read before the rest, which it says to read. */
type ReadFirst = Omit<FollowUpRows, "emails" | "reports">

/**
 * An order the backend was making when it died (`CONTEXT.md`), and the order its payment attempt
 * names: itself, the one made after it, or none.
 */
export type HalfMade = Readonly<{
  kind: "no_payment" | "leftover_copy" | "no_reservation"
  attempt_order: string | null
}>

/** The job's last report of a half-made order. */
export type HalfMadeReport = Readonly<{ order_id: string; at: Date }>

/** What is owed for one order, or for one payment that couldn't become one. */
export type Owed = Readonly<{
  /** The attempt the order names. When it names the order too, its row keeps the job's last failure. */
  attempt_id: string
  order_id: string | null
  emails: readonly OwedEmail[]
  /** The delivered fulfilment whose cash isn't recorded as paid. */
  cash: string | null
  /** Whether a payment online of it was captured, and isn't recorded on it. */
  payment: boolean
  /** Whether it lacks a credit note, or still has an invoice that its cancellation cancels. */
  tax: boolean
  /**
   * What to tell the operator of a half-made order. It is owed nothing else, but for one whose pieces
   * aren't reserved.
   */
  half_made: HalfMade | null
}>

/** An email that something owes, sent or not, and when that happened. */
type Expected = OwedEmail & Readonly<{ since: Instant }>
type ExpectedOf = Readonly<{
  attempt_id: string
  order_id: string | null
  /** When the order was placed, or Razorpay took the refund. */
  since: Instant
  /** When the job last failed at something of it. */
  failed_at: Instant | null
  emails: readonly Expected[]
  cash: Readonly<{ fulfilment: string; since: Instant }> | null
  payment: Readonly<{ since: Instant }> | null
  /** The refunds, the returns and the cancellation that its tax documents don't answer yet. */
  tax: readonly Readonly<{ since: Instant }>[]
  half_made: (HalfMade & Readonly<{ since: Instant }>) | null
}>

/** The emails that say an order's pieces are coming, which wait until they are reserved. */
const SAYS_IT_COMES: readonly FollowUpEmail[] = ["order-confirmed", "owner-new-order"]

const NOTHING = { emails: [], cash: null, payment: null, tax: [], half_made: null } as const

const time = (at: Instant) => new Date(at).getTime()

/**
 * What is owed now: an entry for each order, or refunded payment, that is owed something, in the
 * order the job takes them up.
 */
export function followUpsOwed(rows: FollowUpRows, now: Date): Owed[] {
  const statuses = new Map(rows.emails.map((row) => [row.idempotency_key, row.status]))
  const reported = new Map(rows.reports.map(({ order_id, at }) => [order_id, at]))
  const inTurn = expectedBy(rows, now).sort(byTurn)
  return inTurn.flatMap((one) => {
    const { attempt_id, order_id, failed_at, emails, cash, payment, tax, half_made } = one
    const owed = emails.filter(({ key, since }) => {
      const status = statuses.get(key)
      const late = status === "failure" ? FAILED_LATE_MS : LATE_MS
      return status !== "success" && due(since, late, failed_at, now)
    })
    const unpaid = cash && due(cash.since, FAILED_LATE_MS, failed_at, now) ? cash.fulfilment : null
    const unrecorded = payment !== null && due(payment.since, LATE_MS, failed_at, now)
    const untaxed = tax.some(({ since }) => due(since, FAILED_LATE_MS, failed_at, now))
    // A report of its own paces it: its attempt may name another order, whose emails wait for theirs.
    const lastReport = order_id ? reported.get(order_id) : undefined
    const report = half_made && due(half_made.since, LATE_MS, lastReport, now) ? half_made : null
    if (owed.length === 0 && !unpaid && !unrecorded && !untaxed && !report) return []
    return [
      {
        attempt_id,
        order_id,
        emails: owed.map(({ email, key, record_id }) => ({ email, key, record_id })),
        cash: unpaid,
        payment: unrecorded,
        tax: untaxed,
        half_made: report && { kind: report.kind, attempt_order: report.attempt_order },
      },
    ]
  })
}

/**
 * What the job never failed at goes first, then what it failed at the longest ago, then the oldest.
 * A run ends after a while (finish-follow-ups.ts), and with an Amazon that doesn't answer it gets
 * through one order. By age alone the oldest would be due again before the others had a turn.
 */
function byTurn(a: ExpectedOf, b: ExpectedOf): number {
  const failed = ({ failed_at }: ExpectedOf) => (failed_at ? time(failed_at) : 0)
  return failed(a) - failed(b) || time(a.since) - time(b.since)
}

/** The keys of the emails whose rows the rule needs, before it can say which are owed. */
export function emailKeysOf(rows: ReadFirst, now: Date): string[] {
  return expectedBy(rows, now).flatMap(({ emails }) => emails.map(({ key }) => key))
}

/** The half-made orders whose last reports the rule needs, before it can say which are due. */
export function halfMadeIn(rows: ReadFirst, now: Date): string[] {
  return expectedBy(rows, now).flatMap(({ order_id, half_made }) =>
    order_id && half_made ? [order_id] : []
  )
}

/** Whether it is time: the thing is this late by now, and it is an hour since its last try. */
function due(since: Instant, late: number, triedAt: Instant | null | undefined, now: Date) {
  const from = time(since) + late
  if (now.getTime() < from) return false
  // A try from before this was due was another thing's, or its own first.
  if (!triedAt || time(triedAt) < from) return true
  return now.getTime() - time(triedAt) >= TRY_AGAIN_MS
}

/**
 * What the last 3 days owe that is 10 minutes late by now: every email, sent or not, the cash and
 * the corrections that nothing records yet, and every half-made order.
 */
function expectedBy(
  { orders, attempts, carts, taxes, alerts }: ReadFirst,
  now: Date
): ExpectedOf[] {
  const late = ({ since }: Readonly<{ since: Instant }>) => {
    const age = now.getTime() - time(since)
    return age >= LATE_MS && age <= LOOK_BACK_MS
  }
  const byOrder = orders.flatMap((order): ExpectedOf[] => {
    const attempt_id = readOrderMeta(order.metadata)?.attempt_id
    if (!attempt_id) return []
    const attempt = attempts.find(({ id }) => id === attempt_id)
    const whose = {
      attempt_id,
      order_id: order.id,
      since: order.created_at,
      failed_at: attempt?.follow_up_failed_at ?? null,
    }
    const half = halfMade(order, attempt)
    if (half) {
      // The operator's repair of a leftover copy is to cancel it.
      const told = order.status !== "canceled" && late(half)
      return [{ ...NOTHING, ...whose, half_made: told ? half : null }]
    }
    const documents = taxes.find(({ order_id }) => order_id === order.id)
    const unreserved = order.unreserved === true && order.status !== "canceled"
    const placed = { attempt_order: order.id, since: order.created_at }
    return [
      {
        ...NOTHING,
        ...whose,
        half_made: unreserved && late(placed) ? { kind: "no_reservation", ...placed } : null,
        emails: emailsOfOrder(order, alerts)
          .filter(({ email }) => !unreserved || !SAYS_IT_COMES.includes(email))
          .filter(late),
        cash: cashOfOrder(order).find(late) ?? null,
        payment: onlineOfOrder(order).find(late) ?? null,
        tax: documents ? correctionsMissing(documents).filter(late) : [],
      },
    ]
  })
  const byRefund = attempts.flatMap((attempt): ExpectedOf[] => {
    if (!attempt.refund_taken_at) return []
    const cart = carts.find(({ id }) => id === attempt.cart_id)
    return [
      {
        ...NOTHING,
        attempt_id: attempt.id,
        order_id: null,
        since: attempt.refund_taken_at,
        failed_at: attempt.follow_up_failed_at,
        emails: hasAccount(cart?.customer) ? refundEmail(attempt).filter(late) : [],
      },
    ]
  })
  return [...byOrder, ...byRefund]
}

/** Which of the two half-made orders this is, or null for a whole one. */
function halfMade(
  order: FollowUpOrder,
  attempt: FollowUpAttempt | undefined
): (HalfMade & Readonly<{ since: Instant }>) | null {
  const made = { attempt_order: attempt?.order_id ?? null, since: order.created_at }
  if (attempt?.order_id !== order.id) return { kind: "leftover_copy", ...made }
  return payingPayments(order).length === 0 ? { kind: "no_payment", ...made } : null
}

/** The delivered parcels of an order whose cash it doesn't record as paid. Recording one does all. */
function cashOfOrder(order: FollowUpOrder): Readonly<{ fulfilment: string; since: Instant }>[] {
  if (cashNotRecorded(order).length === 0) return []
  return (order.fulfillments ?? []).flatMap((parcel) =>
    parcel?.delivered_at ? [{ fulfilment: parcel.id, since: parcel.delivered_at }] : []
  )
}

/** The payments online of an order that it doesn't record, each from its own capture on. */
function onlineOfOrder(order: FollowUpOrder): Readonly<{ since: Instant }>[] {
  return onlineNotRecorded(order).map(({ captured_at }) => ({ since: captured_at as Instant }))
}

/** The emails that an order's own rows owe, each once, however long ago. */
function emailsOfOrder(order: FollowUpOrder, alerts: boolean): Expected[] {
  if (order.no_notification) return []
  const payments = payingPayments(order)

  const ofOrder = (email: FollowUpEmail, since: Instant) => expected(email, order.id, since)
  const buyer = hasAccount(order.customer)
  // One that went late is owed its email from then on, not from when it was asked for.
  const refundsOf = (went: (refund: FollowUpRefund) => Instant | null) =>
    payments.flatMap((payment) =>
      (payment.refunds ?? []).flatMap((refund) => {
        const since = refund?.status === RefundStatus.SUCCEEDED ? went(refund) : null
        return refund && since ? [expected("refund-initiated", refund.id, since, payment.id)] : []
      })
    )
  // A cancelled order gets no other email: "We've got your order" would come after its end, and the
  // cancelled email tells of its refunds, but for one that Razorpay took only later (ADR 0191).
  if (order.status === "canceled") {
    const { canceled_at } = order
    if (!buyer || !canceled_at) return []
    const later = refundsOf((refund) =>
      wentAfter(refund, canceled_at) ? (refund.updated_at ?? null) : null
    )
    return [ofOrder("order-cancelled", canceled_at), ...later]
  }

  const alert = alerts ? [ofOrder("owner-new-order", order.created_at)] : []
  if (!buyer) return alert
  const shipped = (order.fulfillments ?? []).flatMap((fulfilment) => {
    const label = fulfilment?.labels?.[0]
    if (!fulfilment?.shipped_at || !label?.tracking_number || !label.tracking_url) return []
    // The operator may have chosen not to notify, which Medusa keeps nowhere.
    if (fulfilment.marked_shipped_by) return []
    // "On its way" would only confuse a shopper who has the parcel, or whom it never reached.
    if (fulfilment.delivered_at || fulfilment.comes_back) return []
    return [expected("order-shipped", fulfilment.id, fulfilment.shipped_at)]
  })
  const refunds = refundsOf(({ created_at }) => created_at)
  return [ofOrder("order-confirmed", order.created_at), ...alert, ...shipped, ...refunds]
}

/**
 * The email about a payment that couldn't become an order, from the moment Razorpay took its refund.
 * A refund from before the store kept that moment has none, and one that Razorpay then failed is the
 * operator's first.
 */
function refundEmail({ id, status, refund_taken_at }: FollowUpAttempt): Expected[] {
  if (!refund_taken_at || (status !== "refund_pending" && status !== "refunded")) return []
  return [expected("payment-refunded-unavailable", id, refund_taken_at)]
}

/** One email about the record its key names, whose function reads that record or another. */
function expected(email: FollowUpEmail, id: string, since: Instant, record_id = id): Expected {
  return { email, key: emailKey(email, id), record_id, since }
}
