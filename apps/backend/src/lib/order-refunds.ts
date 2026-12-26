import { isDeepStrictEqual } from "node:util"

import {
  CASH_ON_DELIVERY,
  RAZORPAY,
  formatDay,
  formatINR,
  formatISTTime,
  istDate,
  paise,
  readOrderMeta,
  toPaise,
  toRupees,
  type Paise,
} from "@artisankatha/shared"
import type { IPaymentModuleService, MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  OrderChangeType,
  PaymentCollectionStatus,
  RefundStatus,
} from "@medusajs/framework/utils"
import {
  cancelOrderWorkflow,
  deleteReservationsByLineItemsWorkflow,
  refundPaymentWorkflow,
} from "@medusajs/medusa/core-flows"

import { UTR } from "../modules/cod/service"
import { orderShipmentLock } from "../modules/logistics/shipping"
import { razorpayAccount } from "../modules/razorpay/account"
import { RazorpayError, type RazorpayApi, type RazorpayRefund } from "../modules/razorpay/client"
import {
  REFUND_NOT_ASKED,
  REFUND_REFUSED,
  REFUND_UNANSWERED,
  REFUND_UNRECORDED,
  recordedRefunds,
  refundCodeOf,
  isRefundId,
  isTheRefundOf,
  refundOnce,
  type RecordedRefund,
} from "../modules/razorpay/payments"
import { recordRefundWorkflow } from "../workflows/refunds/record-refund"
import { recountOrderWorkflow } from "../workflows/refunds/recount-order"
import { creditRefundWorkflow } from "../workflows/refunds/credit-refund"
import { forgetCancelling, isCancelling, noteCancelling, noteGivenUp } from "./cancelling-orders"
import { now } from "./clock"
import { unfinishedBooking, withdrawBooking } from "./courier-booking"
import { causeOf } from "./errors"
import { assertHeld, isGivenUp, isHeld } from "./lease"
import { isUnderWay, workUnderLock, type LockedRun } from "./locks"
import { closeEmptyReceive, openChanges } from "./open-changes"
import { hasTwoSummaries, removeTransactions } from "./order-transactions"
import { PAID_FOR_ORDER_FIELDS, payingPayments } from "./order-view"
import { redisClient } from "./redis"
import { MEANT_FOR_MS, RefundUnmeant, refuseUnmeant, type Doubt } from "./refund-meant"
import {
  ANSWER_WITHIN_MS,
  OWED_FIELDS,
  creditedTwice,
  failedRefunds,
  failureOf,
  isCancelled,
  isMarkedAsPaid,
  madeByHandSince,
  shortOf,
  heldFor,
  leftInRupees,
  isSettledReturn,
  offerOf,
  receiptOf,
  failedUnheard,
  recordOf,
  recordsAfter,
  recordsTold,
  refundsNotRecorded,
  refundsWrittenTwice,
  neverSeen,
  standingOf,
  unsentByHand,
  wentBack,
  type Offer,
  type RefundOrder,
  type RefundPayment,
  type RefundRow,
  type RefundSums,
  type ReturnLine,
  type Standing,
  type Telling,
} from "./refund-work"
import { amountOf, leftOf, refundInPaise, refundOwed } from "./refunds-owed"
import { reportFailure } from "./report"
import { readOwedForReturned } from "./returned-not-refunded"
import {
  dismissWaiting,
  isStillTried,
  isTold,
  neverReached,
  neverWent,
  putOnList,
  readListed,
  readWaiting,
  tell,
  tellOfWaiting,
  type FoundFailed,
} from "./waiting-refunds"

// An order's refunds, from Admin's Refund and Cancel order and from the follow-up job (ADR 0191). The
// money is Razorpay's to send and Medusa's to write down, and the two are asked one after the other,
// so anything can stop in between: Razorpay's answer, the database, the backend. Three rules hold.
//
// - One run at a time works on an order's refunds, under the order's lock.
// - No money goes before the store knows what Razorpay holds already. A refund that it holds and the
//   store has no word of is written down, and is the answer to what was asked.
// - A refund keeps its receipt until it has gone, however often it is tried, and Razorpay takes a
//   receipt once.
//
// Medusa's own workflows do the ordinary work. What they leave undone is done here: the refund whose
// answer was lost, the one that the order's books missed, the one of a cancelled order that Razorpay
// refused, and the one that Razorpay took and failed later.

/** How long a run waits for another's work on the same order, and how long a dead one's lock lasts. */
const REFUND_LOCK = { timeout: 30, expire: 60 } as const
/** A press that finds the order's refunds in other hands says so rather than wait. */
const PRESS_WAIT_S = 5
/** How long Cancel order waits for a shipment that is being created, and how long a dead one's lock lasts. */
const BOOKING_LOCK = { timeout: 30, expire: 60 } as const

type Order = RefundOrder & RefundSums & Readonly<{ currency_code: string; version: number }>

/** Medusa's payment module as it runs. Its type leaves out what it has for each of its records. */
type PaymentRows = Omit<IPaymentModuleService, "listRefunds" | "updatePayment"> &
  Readonly<{
    listRefunds: (
      filters: { payment_id: string },
      config: { withDeleted: true }
    ) => Promise<RefundRow[]>
    updateRefunds: (row: Partial<RefundRow> & Readonly<{ id: string }>) => Promise<unknown>
    restoreRefunds: (ids: string[]) => Promise<unknown>
    softDeleteRefunds: (ids: string[]) => Promise<unknown>
    updatePayment: (payment: Readonly<{ id: string; data: object }>) => Promise<unknown>
  }>

/** The payment module, for a run that still has its lock: one that was given up writes nothing more. */
function paymentModule(container: MedusaContainer): PaymentRows {
  assertHeld()
  return container.resolve(Modules.PAYMENT) as unknown as PaymentRows
}

/** What the operator reads in Admin, in place of a refund. */
const refusal = (words: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, words)
const rupees = (amount: number) => formatINR(toPaise(amount))

const UNKNOWN = (amount: number, again = "Pressing Refund again for the same amount") =>
  `, so nobody knows yet whether the ${rupees(amount)} went. The order lists it meanwhile. The store finds out by itself, usually within 15 minutes, and Sentry tells you if it didn't go. ${again} is safe, but don't make it in Razorpay's dashboard as well.`

const ASKED_FIRST = (amount: number) =>
  `The store asks for a refund reason before it sends another ${rupees(amount)}.`

/** How to go on after reading of what went already. The press may have been for that same money. */
const beside = (amounts: readonly number[], yours: number) =>
  [...amounts, amounts.reduce((sum, one) => sum + one, 0)].some(
    (one) => toPaise(one) === toPaise(yours)
  )
    ? ASKED_FIRST(yours)
    : "Press Refund again if you still want to send yours."

const WENT_AFTER_ALL = (amount: number) =>
  `The ${rupees(amount)} refund that hadn't gone through went after all, and the order shows it. Nothing was sent now.`

/** A refund that went, by its amount and by when Razorpay made it, once a look has read that. */
const wentOf = ({ amount, created_at }: RecordedRefund) => {
  if (created_at === undefined) return rupees(amount / 100)
  const at = new Date(created_at * 1000)
  return `${rupees(amount / 100)} at ${formatISTTime(at)} on ${formatDay(istDate(at))}`
}

const MORE_THAN_OWED =
  "If you mean to give more than that, such as the delivery, choose a refund reason and press Refund again."

const WORDS = {
  busy: "Another refund or cancellation of this order, or a shipment of it, was under way, so nothing was done now. Reload the order, and press again if it's still needed.",
  booking:
    "A shipment of this order is being created right now, so nothing was cancelled. Reload the order in a minute: once its parcel is booked, cancel the fulfilment first, which cancels the courier, and then the order.",
  courierKept: (reference: string, words: string) =>
    `Nothing was cancelled. A courier is booked for this order as ${reference}, and cancelling that at Shiprocket failed: ${words}. Press Cancel order again, or cancel ${reference} in Shiprocket's panel first.`,
  away: "Razorpay can't be reached, so nothing was sent now. Try again in a few minutes.",
  unanswered: (amount: number) => `Razorpay gave no clear answer${UNKNOWN(amount)}`,
  /** Razorpay's own no to one that was asked for before: it says nothing of the first time. */
  refusedAgain: (words: string, amount: number) =>
    `${words}. Nothing was sent now. An earlier press for the same amount had no answer${UNKNOWN(amount)}`,
  stopped: (amount: number) => `Something stopped this refund halfway${UNKNOWN(amount)}`,
  stillUnanswered: (amount: number) =>
    `Nobody knows yet whether the ${rupees(amount)} refund of a moment ago went, so nothing was sent now. Try again in 10 minutes.`,
  found: (amounts: readonly number[], yours: number) =>
    `Nothing was sent now. Razorpay already held a refund of ${amounts.map(rupees).join(" and one of ")} that the store didn't know of, and the order shows it now. ${beside(amounts, yours)}`,
  untold: (amounts: readonly number[], goOn: string) =>
    `Nothing was sent now. ${amounts.map(rupees).join(" and ")} of this payment went back already, and you may not have read so yet: the order shows it. Reload the order. ${goOn}`,
  sentFailed: (amount: number) =>
    `Razorpay had failed the ${rupees(amount)} refund that the order shows already, so this press sent that one again, and no other.`,
  failedAtOnce: (amount: number) =>
    `Razorpay failed the ${rupees(amount)} refund again as soon as it was sent, so nothing went. Its dashboard may say why.`,
  givenUp:
    "The database or a service stopped answering in the middle of this, so it was given up. Reload the order and look at its refunds under Payments before you press again.",
  /** Said after any of the three below. */
  failedBefore: (amounts: readonly number[]) =>
    ` The ${amounts.map(rupees).join(" and the ")} ${amounts.length > 1 ? "are" : "is"} what Razorpay had failed before, and no new refund${amounts.length > 1 ? "s" : ""}.`,
  wentAfterAll: (amount: number) =>
    `${WENT_AFTER_ALL(amount)} Reload the order. ${ASKED_FIRST(amount)}`,
  /** The three below are Send it again's. */
  goneAlready: WENT_AFTER_ALL,
  stillToGo: (amount: number) =>
    `Press Send it again once more if the ${rupees(amount)} is still to go.`,
  unansweredAgain: (amount: number) =>
    `Razorpay gave no clear answer${UNKNOWN(amount, "Pressing Send it again once more")}`,
  notWritten: (amount: number) =>
    `The ${rupees(amount)} went, but the store couldn't write it on the order. It tries again by itself. Don't press Refund again.`,
  cancelled: (left: number, byHand: Paise, sends: "store" | "stopped" | "operator") => {
    const other = `The other ${formatINR(byHand)} had been marked as paid, and nobody sends that by itself: if you haven't yet, send it to the shopper by UPI, and write to them with the UTR.`
    if (left > 0) {
      const goOn = {
        store: `, and the store sends that by itself. To send it now, refund ${rupees(left)}.`,
        stopped: `. The store has stopped trying. To send it, refund ${rupees(left)}.`,
        operator: `. It was paid in cash, and nobody sends that by itself: send the shopper the ${rupees(left)} by UPI first, if you haven't yet, then refund ${rupees(left)} with only the transfer's UTR (12 to 22 letters and digits) as the note. Nothing was written down.`,
      }[sends]
      return `This order is cancelled, so everything left of it goes back${goOn}${byHand > 0 ? ` ${other}` : ""}`
    }
    return byHand > 0
      ? `This order is cancelled, and everything that was paid online for it has gone back. ${other} Nothing was sent now.`
      : "This order is cancelled, and everything paid for it has gone back. Nothing was sent."
  },
  anothers:
    "This payment was for an earlier try of the same bag, which made no order. The store gives it back by itself, so nothing was sent now.",
  markedAsPaid: (amount: number) =>
    `This payment was marked as paid, so nobody sends it back by itself. Send the shopper the ${rupees(amount)} by UPI first, if you haven't yet, then press Refund with only the transfer's UTR (12 to 22 letters and digits) as the note. Nothing was written down.`,
  sameUtr: (amount: number, utr: string) =>
    `The ${rupees(amount)} you sent with the UTR ${utr} is on this order already, so nothing was written down now. Another transfer has a UTR of its own.`,
  partOfTransfer: (written: Paise, utr: string, missing: Paise) =>
    `${formatINR(written)} with the UTR ${utr} is on this order already, so nothing was written down now. Another transfer has a UTR of its own. If this one came to ${formatINR(paise(written + missing))} in all, choose a refund reason and press Refund for the missing ${formatINR(missing)} alone.`,
  notOwed: ({ offered, before, away, left }: Offer) => {
    const back = `${formatINR(before)} of this order went back before anything was owed, and Admin leaves that out`
    if (away === 0) {
      return {
        reason: `${back} when it offers ${formatINR(offered)}: ${left > 0 ? `refund ${formatINR(left)}` : "nothing more is owed"}.`,
        goOn: MORE_THAN_OWED,
      }
    }
    const now = left > 0 ? `refund ${formatINR(left)} now, and the rest` : "nothing is owed until"
    const then = left > 0 ? "once you have received them" : "you have received them"
    return {
      reason: `Admin offers ${formatINR(offered)}, and ${formatINR(away)} of that is for pieces that aren't back yet: ${now} ${then}.${before > 0 ? ` ${back}.` : ""}`,
      goOn: "If you mean to give the money before that, choose a refund reason and press Refund again.",
    }
  },
  wentAlready: (went: readonly RecordedRefund[], yours: number) => ({
    reason: `Razorpay already made a refund of ${went.map(wentOf).join(" and one of ")}.`,
    goOn: `If you mean to send another ${rupees(yours)}, choose a refund reason and press Refund again.`,
  }),
  settledReturn: {
    reason: "This order owes nothing more for the pieces that came back.",
    goOn: MORE_THAN_OWED,
  },
  openChange:
    "This order has an edit, a return or a claim that isn't finished. Confirm it or cancel it first. Nothing was sent.",
} as const

/** Reads an order as the rules read it, or null when there is none. */
async function readOrder(container: MedusaContainer, orderId: string): Promise<Order | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [...REFUND_ORDER_FIELDS, ...SUM_FIELDS],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return (data[0] as unknown as Order | undefined) ?? null
}

const SUM_FIELDS = [
  "currency_code",
  "version",
  "summary.*",
  "credit_lines.amount",
  "payment_collections.id",
  "payment_collections.status",
] as const

/** What the rules read of an order (refund-work.ts), for Query. */
export const REFUND_ORDER_FIELDS = [
  "id",
  "status",
  "canceled_at",
  ...PAID_FOR_ORDER_FIELDS,
  "transactions.id",
  "transactions.reference",
  "transactions.reference_id",
  "transactions.amount",
  "payment_collections.payments.id",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.amount",
  "payment_collections.payments.captured_at",
  "payment_collections.payments.captures.id",
  "payment_collections.payments.captures.amount",
  "payment_collections.payments.refunds.id",
  "payment_collections.payments.refunds.amount",
  "payment_collections.payments.refunds.idempotency_key",
  "payment_collections.payments.refunds.updated_at",
  "payment_collections.payments.refunds.note",
] as const

/** The order of a payment, or none for a payment of no order. */
async function orderOf(container: MedusaContainer, paymentId: string): Promise<string | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "payment",
    fields: ["payment_collection.order.id"],
    filters: { id: paymentId },
  })
  const payment = data[0] as unknown as
    { payment_collection?: { order?: { id: string } | null } | null } | undefined
  return payment?.payment_collection?.order?.id ?? null
}

/** Every refund of a payment, those that Razorpay refused too, which Medusa hides. */
const rowsOf = (container: MedusaContainer, paymentId: string) =>
  paymentModule(container).listRefunds({ payment_id: paymentId }, { withDeleted: true })

/** Where Redis has when the job last looked at an order's refunds (refund-job.ts). */
export const lookedKey = (orderId: string) => `refunds-looked:${orderId}`

/**
 * Works on an order's refunds while nothing else does. A run that was given up is noted, so that the job
 * looks at its order: once when it is given up, and once more if it goes on after all and ends.
 */
export function underRefundLock<Answer>(
  container: MedusaContainer,
  orderId: string,
  run: LockedRun | undefined,
  job: () => Promise<Answer>
): Promise<Answer> {
  const lock = { key: `order-refunds:${orderId}`, ...REFUND_LOCK }
  const note = () =>
    noteGivenUp(orderId).catch((error: unknown) => {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger.warn(`a run that was given up isn't noted order_id=${orderId}: ${causeOf(error)}`)
    })
  const noted = () => job().finally(() => (isHeld() ? undefined : note()))
  const work = { name: "refunds", ids: { order_id: orderId } }
  return workUnderLock(container, lock, work, run, noted).catch(async (error: unknown) => {
    if (isGivenUp(error)) await note()
    throw error
  })
}

/** What Admin's Refund sends. */
export type RefundPress = Readonly<{
  amount?: number
  note?: string
  refund_reason_id?: string
  idempotency_key?: string
  created_by?: string
}>

/**
 * Answers a press: that it is done, or with an error, which is what Admin shows. Says whether the
 * browser was still there for it.
 */
export type AnswerPress = (error?: unknown) => Promise<boolean>

/**
 * Admin's Refund. The money goes once, or the operator reads what became of it.
 *
 * No press sends money while Razorpay holds a refund of the payment that no press was answered about.
 * That is all a press can know for certain. Its own refund may be there already, sent by a press whose
 * answer got lost on the way, by the job or from the dashboard, and whoever reads of it can still say
 * that another is meant. So what is written down is the telling, and only once the answer has gone out:
 * a run that stops anywhere before that, whatever it had written, leaves a refund untold.
 *
 * A press for an amount that an answer in words said went is asked about before it sends another (ADR 0198).
 */
export async function pressRefund(
  container: MedusaContainer,
  paymentId: string,
  press: RefundPress,
  answer: AnswerPress
): Promise<void> {
  const pressedAt = now()
  const orderId = await orderOf(container, paymentId)
  if (!orderId) {
    await refundPaymentWorkflow(container).run({ input: { payment_id: paymentId, ...press } })
    await answer()
    return
  }
  await answered(container, orderId, paymentId, answer, (telling) =>
    refundUnderLock(container, orderId, paymentId, press, pressedAt, telling)
  )
}

/**
 * Order operations' Send it again, on a refund that Razorpay took and then failed (ADR 0199): it goes
 * once, whatever part of it is still to go. Nothing else sends one, on an order that stands or a cancelled
 * one. It is the same refund, so the order's books, its credit note and its email stay as they are, and an
 * edit or a return that is open doesn't hold it up.
 *
 * The answer gets what was sent, in paise, or what the operator reads instead.
 */
export async function pressSendAgain(
  container: MedusaContainer,
  orderId: string,
  refundId: string,
  answer: (error: unknown, sent: Paise) => Promise<boolean>
): Promise<void> {
  const order = await readOrder(container, orderId)
  const payment = order && refundedPayment(order, refundId)
  if (!payment) throw noSuchRefund(orderId, refundId)
  let sent = paise(0)
  await answered(
    container,
    orderId,
    payment.id,
    (error) => answer(error, sent),
    async (telling) => {
      sent = await sendAgainUnderLock(container, orderId, refundId, telling)
    }
  )
}

/**
 * Order operations' Dismiss, on a refund that waits for the operator (ADR 0200): Sentry says nothing more of
 * it. It moves no money, and one that Razorpay failed keeps its Send it again. One that was dealt with
 * meanwhile, or dismissed in another tab, is left as it is.
 */
export async function pressDismiss(
  container: MedusaContainer,
  orderId: string,
  refundId: string,
  dismissed_by: string
): Promise<void> {
  await underRefundLock(container, orderId, { wait: PRESS_WAIT_S }, async () => {
    const listed = await readListed(container, orderId, refundId)
    const unsent = listed.find((one) => neverReached(one) && isTold(one))
    if (unsent) return dismissWaiting(container, unsent, dismissed_by)
    const order = await readOrder(container, orderId)
    const payment = order && refundedPayment(order, refundId)
    if (!payment) {
      if (listed.length > 0) return
      throw noSuchRefund(orderId, refundId)
    }
    // Order operations goes by what Razorpay says now, so it can show one before any look has listed it.
    const { failed } = await lookForPress(container, order, payment)
    const refund = failed.find(({ row }) => row.id === refundId)
    if (!refund) return
    const known = listed.find((one) => !one.ended_at && one.failed_id === refund.failedId)
    if (known && isTold(known)) await dismissWaiting(container, known, dismissed_by)
    if (known) return
    const waiting = { ...refund, orderId, paymentId: payment.id }
    await putOnList(container, waiting, { dismissed_at: now(), dismissed_by })
  }).catch((error: unknown) => {
    throw isUnderWay(error) ? refusal(WORDS.busy) : error
  })
}

const noSuchRefund = (orderId: string, refundId: string) =>
  new MedusaError(
    MedusaError.Types.NOT_FOUND,
    `Order ${orderId} has no refund ${refundId} by Razorpay`
  )

/** The payment by Razorpay that a refund of an order is on. */
const refundedPayment = (order: Order, refundId: string): RefundPayment | undefined =>
  payingPayments(order).find(
    (payment) =>
      payment.provider_id === RAZORPAY &&
      razorpayIdOf(payment) &&
      payment.refunds?.some((row) => row?.id === refundId)
  )

/**
 * Does a press's work under the lock of the order's refunds, and answers it. What the answer says of the
 * payment's refunds is marked once it has gone out to a browser that was there.
 */
async function answered(
  container: MedusaContainer,
  orderId: string,
  paymentId: string,
  answer: AnswerPress,
  work: (telling: Telling) => Promise<void>
): Promise<void> {
  let isAnswered = false
  await underRefundLock(container, orderId, { wait: PRESS_WAIT_S }, async () => {
    const telling: Telling = { told: [], amounts: [], meant: [] }
    const failure = await work(telling).then(
      () => null,
      (cause: unknown) => ({ cause })
    )
    // One that was given up has been answered so already.
    assertHeld()
    const read = await (failure ? answer(failure.cause) : answer())
    isAnswered = true
    if (read && telling.told.length > 0) {
      await markTold(container, paymentId, telling, failure !== null)
    }
    if (read && failure?.cause instanceof RefundUnmeant) await failure.cause.noted()
  }).catch((error: unknown) => {
    if (isUnderWay(error)) throw refusal(WORDS.busy)
    if (!isAnswered) throw isGivenUp(error) ? refusal(WORDS.givenUp) : error
    // The next press reads of it once more than it had to.
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(`a refund that was told isn't marked so order_id=${orderId}: ${causeOf(error)}`)
  })
}

async function refundUnderLock(
  container: MedusaContainer,
  orderId: string,
  paymentId: string,
  asked: RefundPress,
  pressedAt: Date,
  /** Takes what the answer says of the payment's refunds. */
  telling: Telling
): Promise<void> {
  const found = await readOrder(container, orderId)
  const payment = found && allPayments(found).find(({ id }) => id === paymentId)
  if (!found || !payment) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `No payment ${paymentId}`)
  }
  if (!payingPayments(found).includes(payment)) throw refusal(WORDS.anothers)
  const press =
    asked.amount === undefined ? asked : { ...asked, amount: refundInPaise(asked.amount, payment) }
  const amount = press.amount ?? Number(payment.amount)
  // One that is known already is found by what was typed too. The last part of a payment is a paisa
  // less than the parts before it (ADR 0194), and the press may be for one of those.
  const asks = [amount, asked.amount ?? amount].map(toPaise)
  const isAsked = (paise: number) => asks.some((one) => one === paise)
  if (isMarkedAsPaid(found, payment) && utrOf(press) === null && !isSettled(found, payment)) {
    throw refusal(WORDS.markedAsPaid(amount))
  }
  const same = (row: Readonly<{ amount: unknown }>) => isAsked(amountOf(row))
  const rows = await rowsOf(container, paymentId)
  // A press that began before another had its answer knows nothing of that answer, and may be for the
  // same money. The records say when each was given. By hand nothing is recorded, and the row tells.
  const isLater = (at?: Date | string) => at !== undefined && new Date(at) >= pressedAt
  if (
    rows.some((row) => isLive(row) && isLater(row.updated_at)) ||
    recordedRefunds(payment.data).some(({ told_at }) => isLater(told_at))
  ) {
    throw refusal(WORDS.busy)
  }
  await mendBooks(container, found).catch(orOpenChange(container, orderId))

  if (payment.provider_id === RAZORPAY && razorpayIdOf(payment)) {
    const look = await lookForPress(container, found, payment)
    await tellOfWaiting(container, found, payment.id, look)
    // A cancelled order's press sends only what is left of it, so it has nothing to be told first.
    const records = isCancelled(found) ? [] : await recordsOf(container, paymentId)
    const untold = records.filter(isUntold)
    // What this press found just now is the answer to it, one refund or all of them together: it was
    // pressed for that, as when a restored database lacks them.
    const foundNow = untold.filter(({ receipt }) => look.taken.includes(receipt))
    const one = foundNow.find((entry) => isAsked(entry.amount))
    const own = one ? [one] : foundNow
    if (own.length > 0 && isAsked(own.reduce((sum, entry) => sum + entry.amount, 0))) {
      telling.told.push(...own.map(({ refund_id }) => refund_id))
      return
    }
    if (untold.length > 0) {
      telling.told.push(...untold.map(({ refund_id }) => refund_id))
      const amounts = untold.map((entry) => entry.amount / 100)
      // One that was failed and went again is none of the refunds that the operator pressed since.
      const old = untold.filter(({ receipt }) =>
        records.some((entry) => entry.receipt === receipt && entry.status === "failed")
      )
      const tail = old.length > 0 ? WORDS.failedBefore(old.map(({ amount }) => amount / 100)) : ""
      const news = foundNow.length > 0 || untold.some(({ receipt }) => isRefundId(receipt))
      if (news) throw refusal(WORDS.found(amounts, amount) + tail)
      const own = untold.length === 1 && isAsked(untold[0]!.amount)
      const goOn = beside(amounts, amount)
      throw refusal((own ? WORDS.wentAfterAll(amounts[0]!) : WORDS.untold(amounts, goOn)) + tail)
    }
    // Razorpay failed one that the order has already: this press sends that one again.
    // Admin shows nothing new of it, and the operator may have meant another, so the answer is in words.
    const recorded = look.standing.failed.length > 0 ? await recordsOf(container, paymentId) : []
    const bounced = look.standing.failed.find((row) => same(row) || isAsked(shortOf(row, recorded)))
    if (bounced) {
      await sendAgain(container, orderId, payment, bounced).catch((error: unknown) => {
        throw saidOf(error, Number(bounced.amount))
      })
      telling.told.push(...(await untoldIds(container, paymentId)))
      telling.amounts.push(amountOf(bounced))
      // A cancelled order gives back all that is left of it, and nothing beside that.
      const more = isCancelled(found) ? "" : ` ${ASKED_FIRST(Number(bounced.amount))}`
      throw refusal(WORDS.sentFailed(Number(bounced.amount)) + more)
    }
    const waiting = look.standing.unanswered
    const again = waiting.find(same)
    if (again) {
      await sent(container, found, payment, Number(again.amount), telling, () =>
        askAgain(container, found, payment, again)
      )
      return
    }
    for (const row of waiting) {
      if (canStillLand(row)) throw refusal(WORDS.stillUnanswered(Number(row.amount)))
      await drop(container, found, payment, row, await byHandSince(container, payment, row))
    }
  } else {
    // The operator sent the money before the press, and a transfer has a UTR of its own. So the same
    // one pressed again is that refund, whether the backend had died in the first press or not.
    const utr = utrOf(press)
    const again = (row: RefundRow) => same(row) && utr !== null && utrOf(row) === utr
    const written = await finishByHand(container, found, payment)
    if (written.some(again)) return
    const before = rows.find((row) => isLive(row) && again(row))
    if (before) throw refusal(WORDS.sameUtr(Number(before.amount), utr!))
    if (utr) await refuseSameTransfer(container, found, payment, amount, utr, press)
  }

  const order = (await readOrder(container, orderId)) ?? found
  if (isCancelled(order)) {
    await refundOfCancelled(container, order, paymentId, amount, press, telling)
    return
  }
  await refuseOpenChange(container, orderId)
  // The payment as it stands now: a refund of it may have been written down since the first read.
  const current = allPayments(order).find(({ id }) => id === paymentId) ?? payment
  const went = heldFor(recordedRefunds(current.data), asks)
  const { doubts, counted } = await weighOwed(container, order, toPaise(amount))
  const pressed = { reason: press.refund_reason_id, began: pressedAt }
  await refuseUnmeant(current, toPaise(amount), pressed, [...wentAlready(went, amount), ...doubts])
  telling.meant.push(...went.map(({ refund_id }) => refund_id))
  await sent(container, order, payment, amount, telling, async () => {
    await refundNow(container, order, payment, press)
    if (counted > 0) await credit(container, orderId, -toRupees(counted))
  })
}

/** The work of Send it again. Answers what it sent. */
async function sendAgainUnderLock(
  container: MedusaContainer,
  orderId: string,
  refundId: string,
  telling: Telling
): Promise<Paise> {
  const order = (await readOrder(container, orderId))!
  const payment = refundedPayment(order, refundId)!
  const { failed } = await lookForPress(container, order, payment)
  const untold = await untoldOf(container, payment.id)
  const tell = (refunds: readonly RecordedRefund[]) =>
    void telling.told.push(...refunds.map(({ refund_id }) => refund_id))
  const refund = failed.find(({ row }) => row.id === refundId)
  if (!refund) {
    // By an earlier press whose answer was lost, by another tab's, or from the dashboard.
    const gone = payment.refunds!.find((row) => row?.id === refundId)!
    tell(untold.filter(({ receipt }) => receipt === receiptOf(gone)))
    throw refusal(WORDS.goneAlready(Number(gone.amount)))
  }
  const left = toRupees(refund.left)
  // Any of them may have been for this one, and only the operator knows. All of a cancelled order's
  // money goes back, so there is nothing to ask of it.
  if (!isCancelled(order) && untold.length > 0) {
    tell(untold)
    const amounts = untold.map(({ amount }) => amount / 100)
    throw refusal(WORDS.untold(amounts, WORDS.stillToGo(left)))
  }
  const sent = await sendAgain(container, orderId, payment, refund.row).catch((error: unknown) => {
    if (codeOf(error) === REFUND_UNANSWERED) throw refusal(WORDS.unansweredAgain(left))
    throw saidOf(error, left)
  })
  tell([sent])
  return paise(sent.amount)
}

/** The look before a press sends anything, with what went wrong in the operator's words. */
const lookForPress = (
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment
): Promise<Look> =>
  settle(container, order, payment).catch((error: unknown) => {
    if (isRazorpayAway(error)) throw refusal(WORDS.away)
    return orOpenChange(container, order.id)(error)
  })

/**
 * Asks Medusa for a new refund, and writes it on the order. Medusa's own workflow does the same, but
 * writes the transaction before what the refund takes off the total. A backend that died between the two
 * left an order that asked the shopper for its own refund, with nothing to tell that it did.
 *
 * It goes under the receipt of the last one of its amount that didn't go. Razorpay takes a receipt once,
 * so if that one did go, and no list has shown it yet, Razorpay says so instead of sending it twice.
 */
async function refundNow(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  press: RefundPress
): Promise<void> {
  const rows = await rowsOf(container, payment.id)
  const before = new Set(rows.map(({ id }) => id))
  const old =
    payment.provider_id === RAZORPAY ? neverSeen(rows, press.amount ?? payment.amount) : undefined
  // The new row takes the old one's receipt, and has its own time, note and reason.
  if (old) await paymentModule(container).deleteRefunds([old.id])
  const receipt = old && { idempotency_key: receiptOf(old) }
  await paymentModule(container).refundPayment({ payment_id: payment.id, ...press, ...receipt })
  const row = (await rowsOf(container, payment.id)).find(({ id }) => !before.has(id))
  if (row) await record(container, order, payment, row)
}

/**
 * Holds a refund against those of its amount that went, and that the operator was told of in words: a press
 * can be for that same money. By their ids, so one that goes later is asked about by itself.
 */
const wentAlready = (went: readonly RecordedRefund[], amount: number): readonly Doubt[] =>
  went.length === 0
    ? []
    : [
        {
          rule: `went ${went.map(({ refund_id }) => refund_id).join(" ")}`,
          ...WORDS.wentAlready(went, amount),
        },
      ]

/** Whether a refund went, and no press was answered about it. */
const isUntold = ({ status, told_at }: RecordedRefund) => status !== "failed" && !told_at

/** The refunds of a payment that went and that no press was answered about. */
async function untoldOf(
  container: MedusaContainer,
  paymentId: string
): Promise<readonly RecordedRefund[]> {
  return (await recordsOf(container, paymentId)).filter(isUntold)
}

/** What a payment's data records of its refunds now. */
async function recordsOf(
  container: MedusaContainer,
  paymentId: string
): Promise<readonly RecordedRefund[]> {
  const payments = paymentModule(container)
  const { data } = await payments.retrievePayment(paymentId, { select: ["id", "data"] })
  return recordedRefunds(data)
}

/** The same, by Razorpay's ids, for a press that is done. One that can't be read stays untold. */
const untoldIds = (container: MedusaContainer, paymentId: string): Promise<readonly string[]> =>
  untoldOf(container, paymentId).then(
    (untold) => untold.map(({ refund_id }) => refund_id),
    () => []
  )

/** Writes down that a press was answered about these refunds just now, and whether in words. */
function markTold(
  container: MedusaContainer,
  paymentId: string,
  telling: Telling,
  inWords: boolean
): Promise<void> {
  const told_at = now().toISOString()
  return changeRecords(container, paymentId, (records) =>
    recordsTold(records, telling, inWords, told_at)
  )
}

/** The UTR that a refund by UPI has as its note, written one way, or null for any other note. */
function utrOf({ note }: Readonly<{ note?: string | null }>): string | null {
  const utr = note?.trim().toUpperCase() ?? ""
  return UTR.test(utr) ? utr : null
}

/**
 * Stops a refund by UPI under a UTR that is on the payment already. A transfer has one UTR and one amount,
 * so a second amount under it is most often the whole of a transfer whose first amount was typed wrong,
 * and both would be written down. What is missing of it goes with a refund reason, once this has named it.
 * Pressed without one, that amount gets the same words again: it isn't another reading of the transfer.
 *
 * What is missing is another refund than the one pressed. Whatever else there is to doubt about it is said
 * here too, so that the operator who then presses for it isn't asked a second time.
 */
async function refuseSameTransfer(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  amount: number,
  utr: string,
  { refund_reason_id }: RefundPress
): Promise<void> {
  const refunds = await rowsOf(container, payment.id)
  const under = refunds.filter((row) => isLive(row) && utrOf(row) === utr)
  if (under.length === 0) return
  const written = paise(under.reduce((sum, row) => sum + amountOf(row), 0))
  const asked = toPaise(amount)
  if (asked === written) throw refusal(WORDS.sameUtr(amount, utr))
  // With what is under the UTR already, so it ends with the amount that it names once that is written.
  const key = `rest-of-transfer:${payment.id}:${utr}:${written}`
  const isNamed = (await redisClient().get(key)) === String(asked)
  if (isNamed && refund_reason_id) return
  // Less than what is there can only be a part beside it.
  const missing = !isNamed && asked > written ? paise(asked - written) : asked
  const { doubts } = isCancelled(order)
    ? { doubts: [] }
    : await weighOwed(container, order, missing)
  await redisClient().set(key, missing, "PX", MEANT_FOR_MS)
  const reasons = doubts.map(({ reason }) => reason)
  const words = [WORDS.partOfTransfer(written, utr, missing), ...reasons].join(" ")
  throw new RefundUnmeant(words, { ...payment, refunds }, missing, doubts)
}

/**
 * Holds a refund against what the shopper is owed now. Admin offers more than that: a refund made before
 * the piece came back is offered again once it has, and a piece is offered as soon as it is asked back.
 * The operator may mean to give more, so that is a doubt, and no refusal for good.
 *
 * Answers too what had gone back before anything was owed, in paise, when this refund is for the last of
 * what is left: then that was for the same pieces after all, and is no longer off the order's total beside
 * them.
 */
async function weighOwed(
  container: MedusaContainer,
  order: Order,
  amount: Paise
): Promise<Readonly<{ doubts: readonly Doubt[]; counted: Paise }>> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      ...OWED_FIELDS,
      ...["items.detail.return_received_quantity", "items.detail.return_dismissed_quantity"],
    ],
    filters: { id: order.id },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const [read] = data as unknown as (RefundSums & { items?: (ReturnLine | null)[] | null })[]
  const [sums, lines] = [read ?? order, read?.items ?? []]
  if (isSettledReturn(sums, lines)) {
    // Medusa counts the pieces alone. Of a parcel that came back undelivered the whole payment is owed, the
    // delivery too, as its shopper reads (ADR 0206).
    const owed = (await readOwedForReturned(container, [order.id])).get(order.id) ?? 0
    const doubts = amount > owed ? [{ rule: "owed", ...WORDS.settledReturn }] : []
    return { doubts, counted: paise(0) }
  }
  const offer = offerOf(sums, lines)
  if (!offer || amount < offer.left) return { doubts: [], counted: paise(0) }
  if (amount === offer.left) {
    return { doubts: [], counted: offer.away === 0 ? offer.before : paise(0) }
  }
  return { doubts: [{ rule: "owed", ...WORDS.notOwed(offer) }], counted: paise(0) }
}

/** Whether a cancelled order's payment has nothing left to give back, as Medusa's rows have it. */
const isSettled = (order: Order, payment: RefundPayment) =>
  isCancelled(order) && leftOf(payment) === 0

/** A refund of a cancelled order pressed in Admin: everything it has left, or nothing. */
async function refundOfCancelled(
  container: MedusaContainer,
  order: Order,
  paymentId: string,
  amount: number,
  press: RefundPress,
  telling: Telling
): Promise<void> {
  const payment = payingPayments(order).find(({ id }) => id === paymentId)
  // Less than Razorpay refunds is nothing.
  const left = payment && refundOwed(order.status, [payment]) > 0 ? leftInRupees(payment) : 0
  if (!payment || left === 0 || toPaise(left) !== toPaise(amount)) {
    const isTried = isStillTried(order, await readWaiting(container, order.id))
    const byStore = isTried ? "store" : "stopped"
    const sends = payment?.provider_id === CASH_ON_DELIVERY ? "operator" : byStore
    throw refusal(WORDS.cancelled(left, unsentByHand(order), sends))
  }
  await sent(container, order, payment, amount, telling, () =>
    giveBack(container, order, payment, press)
  )
}

/**
 * Sends a refund, and tells the operator what became of it when it throws. It may have gone all the
 * same: with the answer lost, or with the order's books missing it. Whenever the answer is that it
 * went, `telling` gets it: nothing was untold before it was sent, so what is untold now is this one.
 */
async function sent(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  amount: number,
  telling: Telling,
  send: () => Promise<unknown>
): Promise<void> {
  const itWent = async () => void telling.told.push(...(await untoldIds(container, payment.id)))
  const changeOf = ({ updated_at }: RefundRow) => new Date(updated_at).getTime()
  const rows = await rowsOf(container, payment.id)
  const before = new Map(rows.map((row) => [row.id, changeOf(row)]))
  try {
    await send()
  } catch (error) {
    const row = (await rowsOf(container, payment.id)).find(
      (one) => before.get(one.id) !== changeOf(one)
    )
    if (row?.status === RefundStatus.SUCCEEDED) {
      await itWent()
      await record(container, order, payment, row).catch(() => {
        throw refusal(WORDS.notWritten(amount))
      })
      return
    }
    if (row && !nothingWent(error)) {
      await keepAsked(container, row)
      if (payment.provider_id === RAZORPAY && codeOf(error) !== REFUND_UNANSWERED) {
        throw refusal(WORDS.stopped(amount))
      }
    }
    const waited = rows.some((one) => one.id === row?.id && isWaiting(one))
    throw saidOf(error, amount, waited)
  }
  await itWent()
}

/**
 * Whether a failure says itself that no money went for what was asked for just now: Razorpay's own no,
 * the store's or Medusa's before Razorpay was asked, or a note that is no UTR. After any other, a
 * database's among them, the money may have gone.
 */
function nothingWent(error: unknown): boolean {
  return (
    [REFUND_REFUSED, REFUND_NOT_ASKED, REFUND_UNRECORDED].includes(String(codeOf(error))) ||
    (error as MedusaError | null)?.type === MedusaError.Types.INVALID_DATA
  )
}

/** The code of a refund that failed. A workflow rejects with a plain copy of its error, which keeps it. */
const codeOf = (error: unknown): string | undefined =>
  error instanceof RazorpayError
    ? refundCodeOf(error)
    : ((error as { code?: string } | null)?.code ?? undefined)

/**
 * A refund's failure as the operator reads it: what is known of the money, and then Razorpay's words.
 * `waited` is one that was asked for before.
 */
function saidOf(error: unknown, amount: number, waited = false): unknown {
  switch (codeOf(error)) {
    case REFUND_UNANSWERED:
      return refusal(WORDS.unanswered(amount))
    case REFUND_NOT_ASKED:
      return refusal(WORDS.away)
    case REFUND_REFUSED: {
      const words = (error as Error).message.replace(/\.$/, "")
      return refusal(waited ? WORDS.refusedAgain(words, amount) : `${words}. Nothing was sent.`)
    }
    default:
      return error
  }
}

/** Changes what a payment's data records of its refunds. */
async function changeRecords(
  container: MedusaContainer,
  paymentId: string,
  change: (records: readonly RecordedRefund[]) => readonly RecordedRefund[]
): Promise<void> {
  const payments = paymentModule(container)
  const { data } = await payments.retrievePayment(paymentId, { select: ["id", "data"] })
  const records = recordedRefunds(data)
  const refunds = change(records)
  if (isDeepStrictEqual(refunds, records)) return
  await payments.updatePayment({ id: paymentId, data: { ...data, refunds } })
}

const isLive = ({ status, deleted_at }: RefundRow) =>
  status === RefundStatus.SUCCEEDED && !deleted_at
/** Asked for, and nobody knows yet whether it went. */
const isWaiting = ({ status, deleted_at }: RefundRow) =>
  status !== RefundStatus.SUCCEEDED && !deleted_at
/** Whether a refund was asked for so lately that its answer can be on its way. Each press asks once more. */
const canStillLand = ({ updated_at }: RefundRow) =>
  now().getTime() - new Date(updated_at).getTime() < ANSWER_WITHIN_MS

const razorpayIdOf = ({ data }: RefundPayment): string | null => {
  const { razorpay_payment_id: id } = (data ?? {}) as Readonly<{ razorpay_payment_id?: unknown }>
  return typeof id === "string" ? id : null
}

/** Every payment of an order, those of another attempt too. */
const allPayments = (order: Order): RefundPayment[] =>
  (order.payment_collections ?? []).flatMap((collection) =>
    (collection?.payments ?? []).flatMap((payment) => (payment ? [payment] : []))
  )

/** The API of the store's Razorpay account. A store without one has no such payment. */
function api(): RazorpayApi {
  const account = razorpayAccount()
  if (account) return account.api
  throw new MedusaError(
    MedusaError.Types.UNEXPECTED_STATE,
    "Razorpay is not configured: set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET"
  )
}

/**
 * Writes down the refunds of a payment that the operator makes by hand, by UPI for cash, and whose
 * backend died before it had them: the money went before the press. Those that it wrote. One whose
 * note is no UTR is refused as it would have been, and hidden.
 */
async function finishByHand(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment
): Promise<RefundRow[]> {
  const written: RefundRow[] = []
  for (const row of await rowsOf(container, payment.id)) {
    if (row.deleted_at || row.status === RefundStatus.SUCCEEDED) continue
    await askAgain(container, order, payment, row).then(
      () => written.push(row),
      (error: unknown) => {
        if ((error as MedusaError).type !== MedusaError.Types.INVALID_DATA) throw error
      }
    )
  }
  return written
}

/** What a look at Razorpay found of a payment, and what it wrote down. */
type Look = Readonly<{
  /** The receipts of the refunds that the store hadn't recorded. They are written down now. */
  taken: readonly string[]
  standing: Standing
  /** The refunds that wait for the operator's press, since Razorpay failed them. */
  failed: readonly FoundFailed[]
  /** The receipts of those that Razorpay still works on. */
  pending: readonly string[]
}>

/**
 * Holds the store's rows of a payment's refunds against Razorpay's list, writes down every refund
 * that Razorpay has and the store didn't know of, and names each that Razorpay has failed. It sends nothing.
 */
async function settle(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment
): Promise<Look> {
  const held = await api().paymentRefunds(razorpayIdOf(payment)!)
  const captured = (payment.captures ?? []).reduce((sum, one) => sum + (one ? amountOf(one) : 0), 0)
  const taken: string[] = []
  let rows = await rowsOf(container, payment.id)
  // First of all, so that the rest of the look finds them as it finds any other that Razorpay failed.
  const unheard = failedUnheard(order, rows, held, captured, now())
  for (const row of unheard) {
    await takeFailed(container, order, payment, row, held)
    taken.push(receiptOf(row))
  }
  if (unheard.length > 0) rows = await rowsOf(container, payment.id)
  const standing = standingOf(rows, recordedRefunds(payment.data), held, captured)
  // Before anything is written: Medusa counts a refund that waits, and would refuse the ones that went.
  for (const row of standing.lost) {
    const made = standing.unknown.map(({ amount }) => paise(amount))
    await drop(container, order, payment, row, [...madeByHandSince(row, rows), ...made])
  }
  for (const row of standing.landed) {
    await askAgain(container, order, payment, row)
    taken.push(receiptOf(row))
  }
  for (const refund of standing.unknown) {
    taken.push(await takeOver(container, order, payment, refund))
  }
  const { records } = await noteStatuses(container, payment.id, rows, held, standing.replaced)
  taken.push(...standing.replaced.map(({ row }) => receiptOf(row)))
  const failed = failedRefunds(order, rows, records).map((refund) => ({
    ...refund,
    failedId: failureOf(refund.row, records),
  }))
  const pending = records.flatMap(({ status, receipt }) => (status === "pending" ? [receipt] : []))
  return { taken, standing, failed, pending }
}

/**
 * Asks Medusa for a refund again on its own row and under its own receipt. Razorpay's refund under
 * that receipt is taken when it has one, and one is made when it hasn't.
 */
async function askAgain(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  row: RefundRow
): Promise<void> {
  const payments = paymentModule(container)
  const idempotency_key = receiptOf(row)
  // Medusa takes a refund up again by its key, and only one that it takes for failed.
  if (row.deleted_at) await payments.restoreRefunds([row.id])
  await payments.updateRefunds({ id: row.id, idempotency_key, status: RefundStatus.FAILED })
  const amount = row.raw_amount ?? Number(row.amount)
  const asked = { payment_id: payment.id, amount, idempotency_key }
  await askMedusa(container, asked, isWaiting(row))
  await record(container, order, payment, row)
}

/**
 * Has Medusa write down a refund that Razorpay has, or that it was asked for before. Medusa asks
 * Razorpay again, and takes any failure of that for a refusal: it writes the refund down as failed and
 * hides it, and nobody would look at it again. Only Razorpay's own no is one, and to a refund that it was
 * asked for before (`waited`) not even that: a balance too low now says nothing of the first time. After
 * any other failure the row waits, as it did, for the next look.
 */
async function askMedusa(
  container: MedusaContainer,
  asked: Parameters<PaymentRows["refundPayment"]>[0] & Readonly<{ idempotency_key: string }>,
  waited = false
): Promise<void> {
  try {
    await paymentModule(container).refundPayment(asked)
  } catch (error) {
    const isNo =
      (codeOf(error) === REFUND_REFUSED && !waited) ||
      (error as MedusaError).type === MedusaError.Types.INVALID_DATA
    const rows = isNo ? [] : await rowsOf(container, asked.payment_id)
    const row = rows.find((one) => receiptOf(one) === asked.idempotency_key)
    if (row) await keepAsked(container, row)
    throw error
  }
}

/**
 * Writes down a refund that Razorpay took and failed before the store had heard that it took it. It is on the
 * order's books from now on, as when the answer had come, and waits for the operator's press (ADR 0199).
 * The payment's data has it first: by that the provider sends none, and a run that stops after it is
 * finished by the next look.
 */
async function takeFailed(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  row: RefundRow,
  held: readonly RazorpayRefund[]
): Promise<void> {
  const receipt = receiptOf(row)
  await changeRecords(container, payment.id, (records) => [
    ...records.filter((entry) => entry.receipt !== receipt),
    ...held.filter((one) => isTheRefundOf(receipt, one)).map((one) => recordOf(receipt, one)),
  ])
  await askAgain(container, order, payment, row)
}

/**
 * Writes down a refund that nothing of the store's asked for, such as one made in the dashboard.
 * Answers the receipt that its row goes by from now on.
 */
async function takeOver(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  { id, receipt, amount }: RazorpayRefund
): Promise<string> {
  const idempotency_key = receipt ?? id
  await askMedusa(container, {
    payment_id: payment.id,
    amount: amount / 100,
    idempotency_key,
    note: "Made at Razorpay, and written down here afterwards",
  })
  const rows = await rowsOf(container, payment.id)
  const row = rows.find((one) => receiptOf(one) === idempotency_key)
  if (row) await record(container, order, payment, row)
  return idempotency_key
}

/** Writes a refund that went on its order: its transaction, its place in the total, its event. */
async function record(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  { id, amount }: Pick<RefundRow, "id" | "amount">
): Promise<void> {
  assertHeld()
  await recordRefundWorkflow(container).run({
    input: {
      // Razorpay's event can add a payment to an order that was cancelled by then, and Medusa writes
      // no transaction of its capture (ADR 0168).
      captures: isCancelled(order)
        ? (payment.captures ?? []).flatMap((one) =>
            one ? [{ id: one.id, amount: Number(one.amount) }] : []
          )
        : [],
      order_id: order.id,
      payment_id: payment.id,
      refund_id: id,
      amount: Number(amount),
      currency_code: order.currency_code,
    },
  })
}

/** Puts a refund that nobody answered for back to `pending`: Medusa has written it down as failed. */
async function keepAsked(container: MedusaContainer, row: RefundRow): Promise<void> {
  const payments = paymentModule(container)
  await payments.restoreRefunds([row.id])
  await payments.updateRefunds({ id: row.id, status: RefundStatus.PENDING })
}

/**
 * Writes down that a refund never went, as Medusa does with one that Razorpay refused, and tells. From
 * now on it waits for the operator, who is told every day (ADR 0200). `byHand` is what went back from the
 * dashboard since it was pressed, in paise: whoever reads this may have made that in its place, so nobody
 * is told to press again for what went already, and one of the same amount leaves nothing to wait for. A
 * cancelled order gives back everything it has left by itself, so there is nothing to tell of it.
 */
async function drop(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  row: RefundRow,
  byHand: readonly Paise[]
): Promise<void> {
  const left = amountOf(row)
  // On the list first: a run that stops after this finds the refund as it was, and does both again.
  if (!isCancelled(order) && !byHand.includes(left)) {
    const [orderId, paymentId] = [order.id, payment.id]
    const waiting = { orderId, paymentId, row, failedId: null, left }
    await putOnList(container, waiting, { told_at: now() })
  }
  const payments = paymentModule(container)
  await payments.updateRefunds({ id: row.id, status: RefundStatus.FAILED })
  await payments.softDeleteRefunds([row.id])
  if (!isCancelled(order)) tell(container, order.id, neverWent(left, byHand))
}

const byHandSince = async (container: MedusaContainer, payment: RefundPayment, row: RefundRow) =>
  madeByHandSince(row, await rowsOf(container, payment.id))

/** Keeps in the payment's data where Razorpay has each refund now. What it records, and which failed since. */
async function noteStatuses(
  container: MedusaContainer,
  paymentId: string,
  rows: readonly RefundRow[],
  held: readonly RazorpayRefund[],
  replaced: Standing["replaced"]
): Promise<ReturnType<typeof recordsAfter>> {
  let after: ReturnType<typeof recordsAfter> = { records: [], failed: [] }
  await changeRecords(container, paymentId, (recorded) => {
    after = recordsAfter(rows, recorded, held, replaced)
    return after.records
  })
  return after
}

/**
 * Sends a refund again that Razorpay failed, at the operator's press. The order's books have it already,
 * and stay as they are. Answers what the payment's data records of it.
 */
async function sendAgain(
  container: MedusaContainer,
  orderId: string,
  payment: RefundPayment,
  row: RefundRow
): Promise<RecordedRefund> {
  const receipt = receiptOf(row)
  const recorded = await recordsOf(container, payment.id)
  // A part of it can have gone back from the dashboard, and another by an earlier press.
  const amount = shortOf(row, recorded)
  const besides = recorded
    .filter((entry) => entry.receipt === receipt && entry.status !== "failed")
    .map(({ refund_id }) => refund_id)
  const asked = { amount, receipt, notes: {}, besides }
  const refund = await refundOnce(api(), razorpayIdOf(payment)!, asked).catch(
    async (error: unknown) => {
      if (codeOf(error) === REFUND_UNANSWERED) {
        // The refund is an old one by now, so the job would look an hour or a day on, and say nothing of
        // one that it told of today, or that the operator had dismissed.
        await redisClient().del(lookedKey(orderId))
        const waiting = { orderId, paymentId: payment.id, row, failedId: failureOf(row, recorded) }
        await putOnList(container, { ...waiting, left: amount })
      }
      throw error
    }
  )
  const made = recordOf(receipt, refund)
  await changeRecords(container, payment.id, (records) => [...records, made])
  if (refund.status === "failed") throw refusal(WORDS.failedAtOnce(amount / 100))
  return made
}

/**
 * Gives back everything that a payment of a cancelled order has left: under the receipt that Cancel order
 * asked for it with, when that one didn't go. Medusa's workflow would refuse the order once the money had
 * gone.
 */
function giveBack(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  { note, refund_reason_id, created_by }: RefundPress = {}
): Promise<void> {
  const amount = leftInRupees(payment)
  return refundNow(container, order, payment, { amount, note, refund_reason_id, created_by })
}

/** Medusa sends the money first, and then can't write it on an order that has a change open. */
async function refuseOpenChange(container: MedusaContainer, orderId: string): Promise<void> {
  if ((await openChanges(container, orderId)).length > 0) throw refusal(WORDS.openChange)
}

/**
 * For what failed as it was written on an order. Medusa takes nothing beside an open change, and says so
 * in words of its own, so the operator reads the store's.
 */
const orOpenChange =
  (container: MedusaContainer, orderId: string) =>
  async (error: unknown): Promise<never> => {
    await refuseOpenChange(container, orderId)
    throw error
  }

/**
 * Finishes what a run left that stopped after the money went: a refund that the order's transactions
 * don't have, and a change of the order's total that was opened and never confirmed, which would have
 * every later refund and cancellation of the order refused. It also takes back what a run wrote that was
 * given up and went on after the next. It moves no money. Answers whether it found anything.
 *
 * Nothing can be written beside an open change, so a receive with no piece in it is closed first
 * (ADR 0197).
 */
async function mendBooks(container: MedusaContainer, order: Order): Promise<boolean> {
  const open = await closeEmptyReceive(container, order.id)
  // Only a refund and a cancellation open one of this kind, and both hold the lock that this run holds.
  const stopped = open.filter(({ change_type }) => change_type === OrderChangeType.CREDIT_LINE)
  for (const { id, actions } of stopped) {
    assertHeld()
    await container.resolve(Modules.ORDER).deleteOrderChanges(id)
    const newest = newestRefund(order)
    const amount = actions?.[0]?.amount ?? newest?.amount
    if (amount) await credit(container, order.id, Number(amount))
  }
  const twice = await dropSecondOnes(container, order)
  const missing = refundsNotRecorded(order)
  for (const { payment, refund } of missing) await record(container, order, payment, refund)
  const found = twice || stopped.length + missing.length > 0
  if (!isCancelled(order)) return found
  const freed = await freePieces(container, order.id)
  const closed = await closeBooks(container, order.id)
  return found || freed || closed
}

/**
 * Takes back what the books of an order have twice (ADR 0167): a refund's transaction, what it takes off
 * the total, and the summary that Admin goes by. Answers whether there was any.
 */
async function dropSecondOnes(container: MedusaContainer, order: Order): Promise<boolean> {
  const transactions = refundsWrittenTwice(order)
  if (transactions.length > 0) {
    assertHeld()
    await removeTransactions(container, order, transactions)
  }
  // An order whose capture nobody wrote has two lines for its refund, and comes to what it should.
  const over = creditedTwice(order)
  const uncredited = over > 0 && (await credit(container, order.id, -toRupees(over)))
  const summaries = await hasTwoSummaries(container, order)
  if (summaries) {
    assertHeld()
    await recountOrderWorkflow(container).run({ input: { order_id: order.id } })
  }
  return transactions.length > 0 || uncredited || summaries
}

/** Frees the pieces of a cancelled order, if any are reserved. Answers whether any were. */
async function freePieces(container: MedusaContainer, id: string): Promise<boolean> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["items.id"],
    filters: { id },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const [order] = data as unknown as { items: { id: string }[] }[]
  const line_item_id = order!.items.map((item) => item.id)
  const reserved = await container.resolve(Modules.INVENTORY).listReservationItems({ line_item_id })
  if (reserved.length === 0) return false
  assertHeld()
  await deleteReservationsByLineItemsWorkflow(container).run({ input: { ids: line_item_id } })
  return true
}

const newestRefund = (order: Order): RefundRow | undefined =>
  payingPayments(order)
    .flatMap(({ refunds }) => refunds ?? [])
    .filter((row): row is RefundRow => row?.status === RefundStatus.SUCCEEDED)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0]

/** Credits an order with this much at the most, in rupees, or takes it back. Answers whether it had to. */
async function credit(container: MedusaContainer, order_id: string, amount: number) {
  assertHeld()
  const { result } = await creditRefundWorkflow(container).run({ input: { order_id, amount } })
  return result !== null
}

/**
 * Admin's Cancel order. What Razorpay doesn't give back now, the follow-up job gives back.
 *
 * Create shipment and this never run beside each other: Medusa looks for a fulfilment, and one that is
 * being booked has none yet, so the order was cancelled and the courier came for it all the same. The
 * second of the two waits for the first. A parcel that was booked meanwhile refuses the cancellation,
 * and an order that was cancelled meanwhile isn't booked.
 */
export async function pressCancel(
  container: MedusaContainer,
  orderId: string,
  canceled_by: string,
  run?: LockedRun
): Promise<void> {
  const inWords = (words: string) => (error: unknown) => {
    throw !run && isUnderWay(error) ? refusal(words) : error
  }
  const { key } = orderShipmentLock(orderId)
  const work = { name: "shipment", ids: { order_id: orderId } }
  await workUnderLock(container, { key, ...BOOKING_LOCK }, work, run, () =>
    underRefundLock(container, orderId, run, () =>
      cancelUnderLock(container, orderId, canceled_by, run !== undefined)
    ).catch(inWords(WORDS.busy))
  )
    .catch(inWords(WORDS.booking))
    .catch((error: unknown) => {
      throw !run && isGivenUp(error) ? refusal(WORDS.givenUp) : error
    })
}

/**
 * Cancels the courier of a shipment that stopped halfway, before anything else of the order is
 * touched. Medusa holds no fulfilment of it, so it would cancel the order and leave the courier on
 * its way. While Shiprocket keeps the courier, the order stands.
 */
async function withdrawCourier(container: MedusaContainer, orderId: string): Promise<void> {
  const booking = await unfinishedBooking(container, orderId)
  if (!booking) return
  const said = await withdrawBooking(container, booking, (words) =>
    WORDS.courierKept(booking.sr_order_ref, words)
  )
  if (said) throw refusal(said)
}

/** `finishing` is the job's, which goes on with what a press left and begins nothing. */
async function cancelUnderLock(
  container: MedusaContainer,
  orderId: string,
  canceled_by: string,
  finishing: boolean
): Promise<void> {
  const order = await readOrder(container, orderId)
  // The note as it stands now: the press that the job found under way has ended by itself since then.
  const noted = await isCancelling(orderId)
  if (finishing && !noted) return
  if (noted && (!order || isCancelled(order))) {
    if (order) await endCancellation(container, orderId)
    await forgetCancelling(orderId)
    return
  }
  if (order && !isCancelled(order)) {
    await mendBooks(container, order).catch(orOpenChange(container, orderId))
    await refuseOpenChange(container, orderId)
    await withdrawCourier(container, orderId)
    // Medusa gives back what its rows say is left, so they say first what went. The order is
    // cancelled whatever comes of it: the job goes on with what isn't settled here, and tells.
    let isAsRead = true
    for (const payment of payingPayments(order)) {
      if (payment.provider_id !== RAZORPAY || !razorpayIdOf(payment)) continue
      const settled = settle(container, order, payment)
      await settled
        .then((look) => {
          // The look also writes down which of the refunds before it the bank has failed.
          if (look.taken.length > 0 || payment.refunds?.length) isAsRead = false
          return tellOfWaiting(container, order, payment.id, look)
        })
        .catch((error: unknown) => {
          isAsRead = false
          container
            .resolve(ContainerRegistrationKeys.LOGGER)
            .warn(
              `refunds not settled before a cancellation order_id=${orderId}: ${causeOf(error)}`
            )
        })
    }
    // A try before this one that stopped halfway may have sent the rest of the money, so its word stands.
    if (!noted) {
      const current = isAsRead ? order : await readOrder(container, orderId)
      await noteGivenBack(container, current ?? order)
    }
  }
  await noteCancelling({ order_id: orderId, by: canceled_by })
  try {
    await cancelOrderWorkflow(container).run({ input: { order_id: orderId, canceled_by } })
  } catch (error) {
    // While nobody can tell how it ended, the note stays, and the job finishes it (`finishCancellation`).
    const left = await readOrder(container, orderId).catch(() => {
      throw error
    })
    const ended = order && !isCancelled(order) && left && isCancelled(left)
    if (!ended) {
      if (!left || !mustEnd(error, order, left)) await forgetCancelling(orderId)
      throw error
    }
  }
  await endCancellation(container, orderId)
  await forgetCancelling(orderId)
}

/**
 * Writes on an order that is about to be cancelled what of it had gone back by then, when some had: once
 * the cancellation has sent the rest, nothing tells the two apart, and the shopper reads of both (ADR 0205).
 */
async function noteGivenBack(container: MedusaContainer, order: Order): Promise<void> {
  const refund_earlier_paise = wentBack(order)
  // A press before this one, that Medusa refused, wrote it too. Nought then takes back what the bank failed since.
  if (refund_earlier_paise === (readOrderMeta(order.metadata)?.refund_earlier_paise ?? 0)) return
  assertHeld()
  await container.resolve(Modules.ORDER).updateOrders(order.id, {
    metadata: { ...(order.metadata as object | null), refund_earlier_paise },
  })
}

/**
 * Whether a cancellation that failed has to be finished all the same: an order whose money has gone back
 * can't stand. It went in this try, or in one before it that failed too. Medusa's own refusal, as of an
 * order whose parcel is booked, comes before any money.
 */
function mustEnd(error: unknown, before: Order | null, left: Order): boolean {
  if (isCancelled(left)) return false
  if (before && heldOf(left) < heldOf(before)) return true
  const took = payingPayments(left).some(({ captures }) => (captures ?? []).length > 0)
  const refused = (error as MedusaError | null)?.type === MedusaError.Types.NOT_ALLOWED
  return took && heldOf(left) === 0 && !refused
}

/** What an order's payments took and haven't given back. */
const heldOf = (order: Order): number =>
  payingPayments(order).reduce((sum, payment) => sum + leftOf(payment), 0)

/**
 * Does what is left of a cancellation once the order's own row says that it is cancelled. Mostly that is
 * to ask for nothing in place of what went back, and to tell of what was marked as paid. But Medusa can
 * have taken the order for one that isn't cancelled, since the answer to its last write was lost. It put
 * back what it had undone before: the pieces were reserved again, for good, and the refund was taken out
 * of the order's transactions. The email and the tax documents, whose event it took back, are the
 * follow-up job's to send and to issue. Each part finds what an earlier run did.
 */
async function endCancellation(container: MedusaContainer, id: string): Promise<void> {
  const order = await readOrder(container, id)
  if (!order) return
  await mendBooks(container, order)
  const status = PaymentCollectionStatus.CANCELED
  // What the rules read of a collection is its payments, and they alone are in its type.
  const collections = (order.payment_collections ?? []) as unknown as {
    id: string
    status: string
  }[]
  const open = collections.filter((one) => one.status !== status).map((one) => one.id)
  if (open.length > 0) {
    await paymentModule(container).updatePaymentCollections({ id: open }, { status })
  }
  await tellOfMarkedAsPaid(container, (await readOrder(container, id)) ?? order)
}

/** How long it is known that the operator was told what of a cancelled order is theirs to send. */
const TOLD_FOR_MS = 30 * 24 * 60 * 60_000

/**
 * Tells once of what had been marked as paid on a cancelled order. Medusa writes a refund of it too, by
 * its own provider, which sends nobody anything. It is read from the order as it stands: the run that
 * cancelled it may be another than the one that had that refund written.
 */
async function tellOfMarkedAsPaid(container: MedusaContainer, order: Order): Promise<void> {
  const unsent = unsentByHand(order)
  const key = `told-of-marked-as-paid:${order.id}`
  if (unsent === 0 || (await redisClient().get(key))) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const why = `${formatINR(unsent)} of this cancelled order had been marked as paid, and nobody sends that back by itself. If the shopper paid it, send it to them by UPI`
  reportFailure(logger, "refund_failed", { order_id: order.id }, why)
  await redisClient().set(key, "1", "PX", TOLD_FOR_MS)
}

/**
 * Finishes a Cancel order that the operator pressed and whose end nobody saw: its backend died in the
 * middle, or the database went away. One that had got as far as the order's own row has only the rest
 * to put right, and one that has ended since the job read of it nothing. A failure is reported, and the
 * operator presses Cancel order again.
 */
export async function finishCancellation(
  container: MedusaContainer,
  orderId: string,
  canceled_by: string,
  run: LockedRun
): Promise<void> {
  await pressCancel(container, orderId, canceled_by, run).catch((cause: unknown) => {
    if (!isUnderWay(cause)) {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      reportFailure(logger, "cancel_unfinished", { order_id: orderId }, cause)
    }
    throw cause
  })
}

/** Whether a run failed since Razorpay couldn't be reached, so that the next would fail the same way. */
export const isRazorpayAway = (error: unknown): boolean =>
  [REFUND_NOT_ASKED, REFUND_UNANSWERED].includes(String(codeOf(error)))

/**
 * A cancelled order asks for nothing in place of what it gave back, and offers nothing more. Answers
 * whether it did.
 */
async function closeBooks(container: MedusaContainer, orderId: string): Promise<boolean> {
  const order = await readOrder(container, orderId)
  const amounts = (order?.transactions ?? []).flatMap((one) => (one ? [Number(one.amount)] : []))
  const total = (rows: readonly number[]) => rows.reduce((sum, amount) => sum + amount, 0)
  const given = -total(amounts.filter((amount) => amount < 0))
  if (given === 0) return false
  if (await credit(container, orderId, given)) return true
  // While it still has something to give back, less than nothing is what it owes.
  return toPaise(total(amounts)) === 0 && (await credit(container, orderId, -given))
}

/** What a look at an order's refunds came to. */
export type RefundsLook = Readonly<{
  /** It changed something, or only told of a refund that waits for the operator, or neither. */
  outcome: "done" | "reported" | null
  /** Whether money from Razorpay's dashboard may have been for a refund that Razorpay failed. */
  inDoubt: boolean
}>

/**
 * The follow-up job's look at one order's refunds: what Razorpay holds is written down, and what a
 * cancelled order has left is given back. What Razorpay took and failed is told of, and waits for the
 * operator's press (ADR 0199). It holds back nothing else. Each thing that goes wrong is reported with the
 * order, and the first is thrown once the rest has been tried. A refund that Razorpay is still working on
 * is only looked at.
 */
export async function finishRefunds(
  container: MedusaContainer,
  orderId: string,
  run?: LockedRun
): Promise<RefundsLook> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const tell = (cause: unknown) =>
    reportFailure(logger, "refund_failed", { order_id: orderId }, cause)
  const failures: unknown[] = []
  let changed = false
  let told = false
  let inDoubt = false
  const trying = (job: () => Promise<boolean>) =>
    job().then(
      (did) => {
        changed ||= did
      },
      (cause: unknown) => {
        // One that was given up is told once, by whoever waited for it.
        if (isGivenUp(cause)) throw cause
        tell(cause)
        failures.push(cause)
      }
    )

  await underRefundLock(container, orderId, run, async () => {
    const order = await readOrder(container, orderId)
    if (!order) return
    await trying(() => mendBooks(container, order))
    for (const payment of payingPayments(order)) {
      if (payment.provider_id === RAZORPAY && razorpayIdOf(payment)) {
        await trying(async () => {
          const look = await settle(container, order, payment)
          told = (await tellOfWaiting(container, order, payment.id, look)) || told
          inDoubt ||= look.failed.some(({ beside }) => beside !== undefined)
          return finishUnanswered(container, order, payment, look)
        })
      } else {
        await trying(async () => (await finishByHand(container, order, payment)).length > 0)
      }
    }
    const again = (await readOrder(container, orderId)) ?? order
    for (const payment of payingPayments(again)) {
      if (refundOwed(again.status, [payment]) === 0) continue
      const left = rupees(leftInRupees(payment))
      if (payment.provider_id === CASH_ON_DELIVERY) {
        await trying(async () => {
          throw new MedusaError(
            MedusaError.Types.UNEXPECTED_STATE,
            `The order is cancelled, and its ${left} of cash is still with the store. Send it by UPI if you haven't yet, then press Refund in Admin with the UTR as the note`
          )
        })
      } else if (payment.provider_id === RAZORPAY && failures.length === 0) {
        await trying(async () => {
          await giveBack(container, again, payment)
          return true
        })
      }
    }
  }).catch((cause: unknown) => {
    if (!isUnderWay(cause)) tell(cause)
    throw cause
  })
  if (failures.length > 0) throw failures[0]
  return { outcome: changed ? "done" : told ? "reported" : null, inDoubt }
}

/** Settles the refunds that nobody answered for. Answers whether the look or this changed anything. */
async function finishUnanswered(
  container: MedusaContainer,
  order: Order,
  payment: RefundPayment,
  { taken, standing }: Look
): Promise<boolean> {
  let changed = taken.length > 0
  for (const row of standing.unanswered) {
    // Everything that a cancelled order has left goes back, whatever was asked for before: first what
    // waits, under its own receipt, and never the same money under another beside it.
    if (isCancelled(order)) {
      await askAgain(container, order, payment, row)
      changed = true
      continue
    }
    if (canStillLand(row)) continue
    changed = true
    await drop(container, order, payment, row, await byHandSince(container, payment, row))
  }
  return changed
}
