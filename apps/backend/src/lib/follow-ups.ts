import { readOrderMeta } from "@artisankatha/shared"
import { RefundStatus } from "@medusajs/framework/utils"

import type { PaymentAttemptRow } from "../modules/checkout/attempt"
import { emailKey, type FollowUpEmail } from "./email-keys"
import { paymentRows } from "./order-view"
import type { EmailRow } from "./send-email"

// The rule of the follow-up job (ADR 0164, ADR 0167): what the orders of the last 3 days are still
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
// notifications off, no account, no payment yet, or a parcel with no tracking page. Only an order
// that its payment attempt names is followed, so a leftover copy and an order made in Admin send
// nothing.

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

/** How far back the job looks from each thing that happened. */
export const LOOK_BACK_MS = 3 * 24 * HOUR_MS
/** How late an email with no row, or left `pending`, has to be. */
const LATE_MS = 10 * MINUTE_MS
/** How late a failed one has to be: the event's own tries are over after 127 minutes. */
const FAILED_LATE_MS = 3 * HOUR_MS
/** How long the job leaves what it failed at. */
const TRY_AGAIN_MS = HOUR_MS

type Instant = Date | string
/** A list as Query answers it, which may hold gaps. */
type Rows<Row> = readonly (Row | null)[] | null
type Customer = Readonly<{ email?: string | null; has_account?: boolean | null }> | null

/** An order as the rule reads it. */
export type FollowUpOrder = Readonly<{
  id: string
  status: string
  created_at: Instant
  canceled_at?: Instant | null
  metadata?: Record<string, unknown> | null
  no_notification?: boolean | null
  customer?: Customer
  payment_collections?: Rows<
    Readonly<{
      payments?: Rows<
        Readonly<{
          id: string
          refunds?: Rows<Readonly<{ id: string; status: string; created_at: Instant }>>
        }>
      >
    }>
  >
  fulfillments?: Rows<
    Readonly<{
      id: string
      shipped_at?: Instant | null
      /** The operator who marked it as shipped in Admin. A courier's scan leaves it empty. */
      marked_shipped_by?: string | null
      labels?: Rows<Readonly<{ tracking_number?: string | null; tracking_url?: string | null }>>
    }>
  >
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
  /** Medusa's rows for these emails (`emailKeysOf`). */
  emails: readonly EmailRow[]
  /** Whether the store has an inbox for the operator's alert. */
  alerts: boolean
}>

export type OwedEmail = Readonly<{
  email: FollowUpEmail
  /** Its key, which says which email it is. */
  key: string
  /** What its function takes: the order's id, the fulfilment's, the refund's payment's or the attempt's. */
  of: string
}>

/** What is owed for one order, or for one payment that couldn't become one. */
export type Owed = Readonly<{
  /** The attempt that names the order, whose row keeps when the job last failed at these. */
  attempt_id: string
  order_id: string | null
  emails: readonly OwedEmail[]
}>

/** An email that something owes, sent or not, and when that happened. */
type Expected = OwedEmail & Readonly<{ since: Instant }>
type ExpectedOf = Readonly<{
  attempt: FollowUpAttempt
  order_id: string | null
  emails: readonly Expected[]
}>

const time = (at: Instant) => new Date(at).getTime()

/** What is owed now: an entry for each order, or refunded payment, that is owed something. */
export function followUpsOwed(rows: FollowUpRows, now: Date): Owed[] {
  const statuses = new Map(rows.emails.map((row) => [row.idempotency_key, row.status]))
  return expectedBy(rows, now).flatMap(({ attempt, order_id, emails }) => {
    const owed = emails.filter(({ key, since }) =>
      due(since, statuses.get(key), attempt.follow_up_failed_at, now)
    )
    if (owed.length === 0) return []
    return [
      {
        attempt_id: attempt.id,
        order_id,
        emails: owed.map(({ email, key, of }) => ({ email, key, of })),
      },
    ]
  })
}

/** The keys of the emails whose rows the rule needs, before it can say which are owed. */
export function emailKeysOf(rows: Omit<FollowUpRows, "emails">, now: Date): string[] {
  return expectedBy(rows, now).flatMap(({ emails }) => emails.map(({ key }) => key))
}

/** Whether it is time to send an email: it hasn't gone, it is late, and the job may try it again. */
function due(
  since: Instant,
  status: EmailRow["status"] | undefined,
  failedAt: Instant | null,
  now: Date
): boolean {
  if (status === "success") return false
  const from = time(since) + (status === "failure" ? FAILED_LATE_MS : LATE_MS)
  if (now.getTime() < from) return false
  // A failure from before this email was due was another email's, or its own first try.
  if (!failedAt || time(failedAt) < from) return true
  return now.getTime() - time(failedAt) >= TRY_AGAIN_MS
}

/** Every email of the last 3 days that is late by now, sent or not. */
function expectedBy(
  { orders, attempts, carts, alerts }: Omit<FollowUpRows, "emails">,
  now: Date
): ExpectedOf[] {
  const byOrder = orders.flatMap((order): ExpectedOf[] => {
    const attemptId = readOrderMeta(order.metadata)?.attempt_id
    const attempt = attempts.find(({ id, order_id }) => id === attemptId && order_id === order.id)
    if (!attempt) return []
    return [{ attempt, order_id: order.id, emails: emailsOfOrder(order, alerts) }]
  })
  const byRefund = attempts.map((attempt): ExpectedOf => {
    const cart = carts.find(({ id }) => id === attempt.cart_id)
    return {
      attempt,
      order_id: null,
      emails: hasAccount(cart?.customer) ? refundEmail(attempt) : [],
    }
  })
  const late = ({ since }: Expected) => {
    const age = now.getTime() - time(since)
    return age >= LATE_MS && age <= LOOK_BACK_MS
  }
  return [...byOrder, ...byRefund].map((one) => ({ ...one, emails: one.emails.filter(late) }))
}

/** The emails that an order's own rows owe, each once, however long ago. */
function emailsOfOrder(order: FollowUpOrder, alerts: boolean): Expected[] {
  // The emails say how the order was paid, so one with no payment yet waits for its repair.
  const payments = paymentRows(order)
  if (order.no_notification || payments.length === 0) return []

  const ofOrder = (email: FollowUpEmail, since: Instant) => expected(email, order.id, since)
  const buyer = hasAccount(order.customer)
  // A cancelled order gets no other email: "We've got your order" would come after its end, and
  // the cancelled email tells of its refunds.
  if (order.status === "canceled") {
    return buyer && order.canceled_at ? [ofOrder("order-cancelled", order.canceled_at)] : []
  }

  const alert = alerts ? [ofOrder("owner-new-order", order.created_at)] : []
  if (!buyer) return alert
  const shipped = (order.fulfillments ?? []).flatMap((fulfilment) => {
    const label = fulfilment?.labels?.[0]
    if (!fulfilment?.shipped_at || !label?.tracking_number || !label.tracking_url) return []
    // The operator may have chosen not to notify, which Medusa keeps nowhere.
    if (fulfilment.marked_shipped_by) return []
    return [expected("order-shipped", fulfilment.id, fulfilment.shipped_at)]
  })
  const refunds = payments.flatMap((payment) =>
    (payment.refunds ?? []).flatMap((refund) =>
      refund?.status === RefundStatus.SUCCEEDED
        ? [expected("refund-initiated", refund.id, refund.created_at, payment.id)]
        : []
    )
  )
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

/** One email about the record its key names, whose function takes that record's id or another's. */
function expected(email: FollowUpEmail, id: string, since: Instant, of = id): Expected {
  return { email, key: emailKey(email, id), of, since }
}

/** Whether an email can go to a customer: an account's, never a guest's record. */
function hasAccount(customer: Customer | undefined): boolean {
  return Boolean(customer?.has_account && customer.email)
}
