import { CASH_ON_DELIVERY, RAZORPAY, paise, toPaise, type Paise } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { OrderStatus, RefundStatus } from "@medusajs/framework/utils"

import { UTR } from "../modules/cod/service"
import type { RazorpayRefund } from "../modules/razorpay/client"
import {
  isRefundId,
  isTheRefundOf,
  recordedRefunds,
  type RecordedRefund,
} from "../modules/razorpay/payments"
import type { OrderOfPayment, PaymentCollections } from "./order-view"
import { givenBack, payingPayments } from "./order-view"
import { LEAST_REFUND_PAISE, amountOf, leftOf, refundOwed } from "./refunds-owed"

// The rules of an order's refunds (ADR 0191). A refund is in three places: Medusa's row, which the
// order's books, its credit note and its email go by; the order's transaction; and Razorpay, which
// has the money. They come apart when an answer is lost, when the backend dies, and when Razorpay
// fails a refund it had taken. What is asked here is where they stand apart. The run that puts them
// right is order-refunds.ts, and it holds the order's lock.
//
// A row says one of three things. `succeeded`: the money went. `pending`: it was asked for, and
// nobody knows yet whether it went, as Medusa leaves one when the backend dies in the call. The store
// puts one back to `pending` when Razorpay didn't answer, where Medusa would write `failed`.
// `failed`, which Medusa hides: Razorpay refused it, and nothing went.

type Instant = Date | string

/** A refund as Medusa's row has it. */
export type RefundRow = Readonly<{
  id: string
  amount: unknown
  raw_amount?: BigNumberInput
  status: string
  /** The receipt it was asked for under, when that isn't its own id. */
  idempotency_key?: string | null
  metadata?: Record<string, unknown> | null
  note?: string | null
  created_at: Instant
  updated_at: Instant
  /** Medusa hides one that was refused. */
  deleted_at?: Instant | null
}>

/** A payment as the rules read it. */
export type RefundPayment = Readonly<{
  id: string
  provider_id: string
  data?: unknown
  amount: unknown
  captured_at?: Instant | null
  captures?: readonly (Readonly<{ id: string; amount: unknown }> | null)[] | null
  refunds?: readonly (RefundRow | null)[] | null
}>

/** An order as the rules read it. */
export type RefundOrder = OrderOfPayment &
  PaymentCollections<RefundPayment> &
  Readonly<{
    id: string
    status: string
    canceled_at?: Instant | null
    transactions?:
      | readonly (Readonly<{
          id?: string
          reference?: string | null
          reference_id?: string | null
          amount: unknown
        }> | null)[]
      | null
  }>

const THE_STORES: readonly string[] = [RAZORPAY, CASH_ON_DELIVERY]

/**
 * Whether a payment is the part of a shopper's order that the operator marked as paid, such as a piece
 * that an edit added. Medusa's own provider keeps it, which sends nobody anything: a refund of it is
 * the operator's transfer by UPI, as a cash payment's is. An order made in Admin has no payment of the
 * store's own, and how it was paid is the operator's to know.
 */
export function isMarkedAsPaid(order: RefundOrder, { provider_id }: RefundPayment): boolean {
  return (
    !THE_STORES.includes(provider_id) &&
    payingPayments(order).some((payment) => THE_STORES.includes(payment.provider_id))
  )
}

/**
 * What of a cancelled order was marked as paid and went back to nobody, as far as the store knows, in
 * paise. Cancel order has Medusa write a refund of it, which sent nothing: one that was sent names the
 * transfer's UTR.
 */
export function unsentByHand(order: RefundOrder): Paise {
  const parts = payingPayments(order).filter((payment) => isMarkedAsPaid(order, payment))
  return paise(
    parts.reduce(
      (sum, payment) =>
        present(payment.refunds)
          .filter((row) => succeeded(row) && !UTR.test(row.note?.trim() ?? ""))
          .reduce((unsent, row) => unsent + amountOf(row), sum + leftOf(payment)),
      0
    )
  )
}

/** The receipt that Razorpay has a refund under. */
export const receiptOf = ({ id, idempotency_key }: RefundRow): string => idempotency_key ?? id

const present = <Row>(rows: readonly (Row | null)[] | null | undefined): Row[] =>
  (rows ?? []).filter((row): row is Row => row !== null)

const succeeded = ({ status, deleted_at }: RefundRow) =>
  status === RefundStatus.SUCCEEDED && !deleted_at
/** Asked for, and nobody knows yet whether it went. */
const asked = ({ status, deleted_at }: RefundRow) =>
  status !== RefundStatus.SUCCEEDED && !deleted_at

/**
 * The refunds that went and that the order's transactions don't have, as when the database failed
 * just after the money went. Cancel order writes a refund's transaction under the payment's id, so
 * one of those answers for one refund of the same amount.
 */
export function refundsNotRecorded(
  order: RefundOrder
): Readonly<{ payment: RefundPayment; refund: RefundRow }>[] {
  const written = present(order.transactions).filter(({ reference }) => reference === "refund")
  return payingPayments(order).flatMap((payment) => {
    const ofCancel = written
      .filter(({ reference_id }) => reference_id === payment.id)
      .map((one) => Math.abs(amountOf(one)))
    return present(payment.refunds)
      .filter(succeeded)
      .filter(({ id }) => !written.some(({ reference_id }) => reference_id === id))
      .filter((refund) => {
        const answer = ofCancel.indexOf(amountOf(refund))
        if (answer >= 0) ofCancel.splice(answer, 1)
        return answer < 0
      })
      .map((refund) => ({ payment, refund }))
  })
}

/**
 * The transactions that write a refund on its order a second time, by their ids. A run that was given up
 * can write one after the next run has: under the refund's id, or for a Cancel order under the payment's.
 */
export function refundsWrittenTwice(order: RefundOrder): string[] {
  const written = present(order.transactions).filter(({ reference }) => reference === "refund")
  return payingPayments(order).flatMap((payment) => {
    const ofCancel = written.filter(({ reference_id }) => reference_id === payment.id)
    const takeFor = (row: RefundRow) => {
      const at = ofCancel.findIndex((one) => Math.abs(amountOf(one)) === amountOf(row))
      return at < 0 ? [] : ofCancel.splice(at, 1)
    }
    const rows = present(payment.refunds)
      .filter(succeeded)
      .map((row) => ({ row, own: written.filter(({ reference_id }) => reference_id === row.id) }))
    // Those that are the only word of their refund are taken first, so what is left is of another.
    for (const { row, own } of rows) if (own.length === 0) takeFor(row)
    return rows.flatMap(({ row, own }) =>
      own.length === 0 ? [] : [...own.slice(1), ...takeFor(row)].flatMap(({ id }) => id ?? [])
    )
  })
}

/**
 * What an order was credited a second time, in paise: a run that was given up can write the line after the
 * next run has. No order is credited more than went back of it, so then one of its lines is there twice.
 */
export function creditedTwice(order: RefundOrder & RefundSums): Paise {
  const lines = present(order.credit_lines).map(amountOf)
  const went = payingPayments(order).flatMap(({ refunds }) => present(refunds).filter(succeeded))
  const sum = (amounts: readonly number[]) => amounts.reduce((total, one) => total + one, 0)
  const over = sum(lines) - sum(went.map(amountOf))
  const twice = lines.filter((one, at) => one >= over && lines.indexOf(one) !== at)
  return paise(over > 0 ? Math.max(0, ...twice) : 0)
}

/** Where a payment's refunds stand apart from what Razorpay holds. */
export type Standing = Readonly<{
  /** Asked for with no answer, or taken for refused, and Razorpay has them. */
  landed: readonly RefundRow[]
  /** Asked for with no answer, and Razorpay's list doesn't have them. */
  unanswered: readonly RefundRow[]
  /**
   * The same, of more than Razorpay still has of the payment, so they can't land any more. Beside such a
   * row Medusa has no room for the refunds that took the money instead.
   */
  lost: readonly RefundRow[]
  /**
   * Razorpay has them, and nothing of the store's asked for them: made in its dashboard. The amount is
   * the part that is in place of no failed one.
   */
  unknown: readonly RazorpayRefund[]
  /** They went, and Razorpay failed them after that: the store has the money again. */
  failed: readonly RefundRow[]
  /** What the operator gave back in Razorpay's dashboard in place of a failed one, and how much of it. */
  replaced: readonly Readonly<{ row: RefundRow; by: RazorpayRefund }>[]
}>

/**
 * Holds a payment's rows, the hidden ones too, against Razorpay's list of its refunds. `captured` is
 * what the payment took, in paise: once all of it has gone back, nothing that failed is still to go.
 */
export function standingOf(
  rows: readonly RefundRow[],
  recorded: readonly RecordedRefund[],
  held: readonly RazorpayRefund[],
  captured: number
): Standing {
  const answersOf = (row: RefundRow) => {
    const receipt = receiptOf(row)
    return held.filter(
      (one) =>
        isTheRefundOf(receipt, one) ||
        recorded.some((entry) => entry.receipt === receipt && entry.refund_id === one.id)
    )
  }
  const goesTo = (row: RefundRow) => answersOf(row).find(({ status }) => status !== "failed")

  const went = rows.filter(succeeded)
  const taken = new Set(went.map((row) => goesTo(row)?.id))
  const others = rows.filter((row) => !succeeded(row))
  const landed = others.filter((row) => {
    const refund = goesTo(row)
    if (!refund || taken.has(refund.id)) return false
    taken.add(refund.id)
    return true
  })
  const back = held.reduce((sum, { amount, status }) => sum + (status === "failed" ? 0 : amount), 0)
  let room = captured - back
  const waiting = others.filter((row) => asked(row) && !landed.includes(row))
  const lost = waiting.filter((row) => {
    if (amountOf(row) > room) return true
    room -= amountOf(row)
    return false
  })
  const unknown = held.filter(
    (one) => one.status !== "failed" && !rows.some((row) => answersOf(row).includes(one))
  )
  // What is still short of a row: one from the dashboard can be for a part of it alone (recordsAfter).
  const partOf = (row: RefundRow, one: RazorpayRefund) =>
    recorded.find((entry) => entry.refund_id === one.id && entry.receipt === receiptOf(row))
      ?.amount ?? one.amount
  const short = (row: RefundRow) =>
    answersOf(row)
      .filter(({ status }) => status !== "failed")
      .reduce((left, one) => left - partOf(row, one), Number(amountOf(row)))
  // One that Razorpay's list leaves out is taken for gone: only its own word that one failed lets it be
  // sent again. Less than its least refund can't be.
  const bounced = went
    .filter((row) => answersOf(row).length > 0 && short(row) >= LEAST_REFUND_PAISE)
    .map((row) => ({ row, left: short(row) }))
  // Medusa takes no more refunds than the payment took. Those from the dashboard that don't fit beside
  // the rows are for what failed: Razorpay took no more than there was.
  const live = rows.filter((row) => !row.deleted_at && !lost.includes(row))
  const total = [...live.map(amountOf), ...unknown.map(({ amount }) => amount)]
  const fits = total.reduce<number>((sum, amount) => sum + amount, 0) <= captured
  const { replaced, rest } = fits ? oneForOne(bounced, unknown) : sharedOut(bounced, unknown)
  const isPaid = ({ row, left }: Bounced) =>
    replaced.reduce((sum, one) => sum - (one.row === row ? one.by.amount : 0), left) <
    LEAST_REFUND_PAISE
  return {
    landed,
    unanswered: waiting.filter((row) => !lost.includes(row)),
    lost,
    unknown: rest,
    failed: back >= captured ? [] : bounced.filter((one) => !isPaid(one)).map(({ row }) => row),
    replaced,
  }
}

/**
 * The refunds that Razorpay took and then failed before the store had heard that it took them. Medusa hides
 * the one that Cancel order asked for, so of a cancelled order those count too: the last first, for as long
 * as the payment has room for them. One that was asked for just now and that Razorpay's list doesn't have
 * can still show up there, so its room is left to it. On an order that stands a hidden one stays out of its
 * books: the operator read that nothing went.
 */
export function failedUnheard(
  order: Pick<RefundOrder, "status">,
  rows: readonly RefundRow[],
  held: readonly RazorpayRefund[],
  captured: number,
  now: Date
): RefundRow[] {
  const answersOf = (row: RefundRow) => held.filter((one) => isTheRefundOf(receiptOf(row), one))
  const stands = (row: RefundRow) => answersOf(row).some(({ status }) => status !== "failed")
  const others = rows.filter((row) => !succeeded(row) && !stands(row))
  const failed = others.filter((row) => answersOf(row).length > 0)
  const canStillShow = (row: RefundRow) =>
    !failed.includes(row) && now.getTime() - time(row.updated_at) < ANSWER_WITHIN_MS
  const counted = rows.filter((row) => !row.deleted_at || stands(row))
  let room = counted.reduce((left, row) => left - amountOf(row), captured)
  const hidden = isCancelled(order) ? others.filter((row) => row.deleted_at) : []
  hidden.sort((a, b) => time(b.created_at) - time(a.created_at))
  const fitting = hidden.filter((row) => {
    if (amountOf(row) > room || !(failed.includes(row) || canStillShow(row))) return false
    room -= amountOf(row)
    return failed.includes(row)
  })
  return [...failed.filter(asked), ...fitting]
}

/** A refund that Razorpay failed, and how much of it is still to go. */
type Bounced = Readonly<{ row: RefundRow; left: number }>
type Shared = Readonly<{ replaced: Standing["replaced"]; rest: readonly RazorpayRefund[] }>

/** Takes each of the dashboard's refunds for the failed one of its amount. */
function oneForOne(rows: readonly Bounced[], refunds: readonly RazorpayRefund[]): Shared {
  const rest = [...refunds]
  const replaced = rows.flatMap(({ row, left }) => {
    const at = rest.findIndex(({ amount }) => amount === left)
    return at < 0 ? [] : [{ row, by: rest.splice(at, 1)[0]! }]
  })
  return { replaced, rest }
}

/** Takes the dashboard's refunds for what failed first, whatever their amounts. The rest is new. */
function sharedOut(rows: readonly Bounced[], refunds: readonly RazorpayRefund[]): Shared {
  const short = rows.map((one) => ({ ...one }))
  const replaced: Standing["replaced"][number][] = []
  const rest = refunds.flatMap((refund) => {
    let { amount } = refund
    for (const one of short) {
      const part = Math.min(one.left, amount)
      if (part === 0) continue
      one.left -= part
      amount -= part
      replaced.push({ row: one.row, by: { ...refund, amount: part } })
    }
    return amount > 0 ? [{ ...refund, amount }] : []
  })
  return { replaced, rest }
}

/**
 * The refund of more than a failed one that was made in Razorpay's dashboard after it, if there is one.
 * It may have been for the failed one too, and only the operator knows. One of the same amount is taken
 * in its place, and one of less can't have been for all of it.
 */
export function largerByHand(
  row: RefundRow,
  recorded: readonly RecordedRefund[]
): RecordedRefund | undefined {
  const from = recorded.findIndex(({ receipt }) => receipt === receiptOf(row))
  return recorded
    .slice(from + 1)
    .find(
      ({ receipt, status, amount }) =>
        isRefundId(receipt) && status !== "failed" && amount > amountOf(row)
    )
}

/**
 * What went back from Razorpay's dashboard since a refund was asked for in Admin, in paise. Any of it
 * may have been made in that one's place, when nobody knew what had become of it.
 */
export function madeByHandSince(
  asked: Pick<RefundRow, "created_at">,
  rows: readonly RefundRow[]
): Paise[] {
  return rows
    .filter((row) => isRefundId(receiptOf(row)))
    .filter(({ created_at }) => time(created_at) > time(asked.created_at))
    .map(amountOf)
}

/** The last refund of an amount, in rupees, that the store asked for and that hasn't gone, as far as it knows. */
export function neverSeen(rows: readonly RefundRow[], rupees: unknown): RefundRow | undefined {
  return rows
    .filter((row) => row.deleted_at && !succeeded(row) && !isRefundId(receiptOf(row)))
    .filter((row) => amountOf(row) === amountOf({ amount: rupees }))
    .sort((a, b) => time(b.created_at) - time(a.created_at))[0]
}

/** A refund that never reached Razorpay, as the list of those that wait for the operator has it (ADR 0200). */
export type UnsentRefund = Readonly<{
  receipt: string
  amount_paise: number
  /** When it was asked for. */
  asked_at: Instant
}>

/**
 * Whether a refund that never reached Razorpay still waits for the operator. It doesn't once it was asked for
 * again, once another of its amount went after it, or once the payment has nothing left to give back. All
 * that a cancelled order has left goes back by itself.
 */
export function isStillUnsent(
  order: Pick<RefundOrder, "status">,
  payment: Pick<RefundPayment, "captures" | "refunds">,
  { receipt, amount_paise, asked_at }: UnsentRefund
): boolean {
  if (isCancelled(order) || leftOf(payment) < LEAST_REFUND_PAISE) return false
  return !present(payment.refunds).some(
    (row) =>
      !row.deleted_at &&
      (receiptOf(row) === receipt ||
        (succeeded(row) && amountOf(row) === amount_paise && time(row.created_at) > time(asked_at)))
  )
}

/** What is still to go of a refund that Razorpay failed, by what the payment's data records of it. */
export function shortOf(row: RefundRow, recorded: readonly RecordedRefund[]): Paise {
  const given = recorded
    .filter(({ receipt, status }) => receipt === receiptOf(row) && status !== "failed")
    .reduce((sum, { amount }) => sum + amount, 0)
  return paise(Math.max(amountOf(row) - given, 0))
}

/**
 * Whether Razorpay failed a refund that a row says went, and no other has taken its place. One without an
 * entry is from another account. The dashboard can have given a part of one that failed (recordsAfter).
 */
const isBounced = (row: RefundRow, recorded: readonly RecordedRefund[]): boolean =>
  recorded.some(({ receipt }) => receipt === receiptOf(row)) &&
  shortOf(row, recorded) >= LEAST_REFUND_PAISE

/** Razorpay's id of the refund that failed last of those under a row's receipt. */
export const failureOf = (row: RefundRow, recorded: readonly RecordedRefund[]): string =>
  recorded
    .filter(({ receipt, status }) => receipt === receiptOf(row) && status === "failed")
    .at(-1)!.refund_id

/** A refund that Razorpay took and then failed. It goes again at the operator's press alone (ADR 0199). */
export type FailedRefund = Readonly<{
  row: RefundRow
  /** What of it is still to go. */
  left: Paise
  /** A larger amount that went back from the dashboard since, which may have been for it too. */
  beside?: Paise
}>

/**
 * The refunds of a payment that wait for the operator's press, by what its data records of them. All of a
 * cancelled order's money goes back, so nothing from the dashboard can have been in place of one of those.
 */
export function failedRefunds(
  order: Pick<RefundOrder, "status">,
  rows: readonly RefundRow[],
  recorded: readonly RecordedRefund[]
): FailedRefund[] {
  return rows
    .filter((row) => succeeded(row) && isBounced(row, recorded))
    .map((row) => {
      const byHand = isCancelled(order) ? undefined : largerByHand(row, recorded)
      const left = shortOf(row, recorded)
      return { row, left, ...(byHand && { beside: paise(byHand.amount) }) }
    })
}

/**
 * What of an order went back and stands, in paise. What is still to go of one that Razorpay failed isn't in
 * it: its row says that it went, and the shopper hasn't got it (ADR 0205).
 */
export function wentBack(order: RefundOrder): Paise {
  const waits = payingPayments(order)
    .flatMap(({ data, refunds }) => failedRefunds(order, present(refunds), recordedRefunds(data)))
    .reduce((sum, { left }) => sum + left, 0)
  return paise(givenBack(order) - waits)
}

/** What a payment's data records of its refunds after a look, and which Razorpay failed since the last. */
export function recordsAfter(
  rows: readonly RefundRow[],
  recorded: readonly RecordedRefund[],
  held: readonly RazorpayRefund[],
  replaced: Standing["replaced"]
): Readonly<{ records: readonly RecordedRefund[]; failed: readonly RecordedRefund[] }> {
  const known = recorded.map((entry) => {
    const refund = held.find(({ id }) => id === entry.refund_id)
    // The amount stays as it was recorded: one from the dashboard can be for a part of its own alone.
    return refund
      ? { ...entry, ...recordOf(entry.receipt, { ...refund, amount: entry.amount }) }
      : entry
  })
  // One whose answer was lost as it was sent again is on the order already, and in no record.
  const unheard = rows.filter(succeeded).flatMap((row) =>
    held
      .filter((one) => isTheRefundOf(receiptOf(row), one))
      .filter(({ id }) => !recorded.some(({ refund_id }) => refund_id === id))
      .map((one) => recordOf(receiptOf(row), one))
  )
  return {
    records: [...known, ...unheard, ...replaced.map(({ row, by }) => recordOf(receiptOf(row), by))],
    failed: [
      ...known.filter(
        ({ status }, index) => status === "failed" && recorded[index]!.status !== status
      ),
      ...unheard.filter(({ status }) => status === "failed"),
    ],
  }
}

/** What a payment's data records of a refund at Razorpay, under the receipt that its row goes by. */
export const recordOf = (
  receipt: string,
  { id, amount, status, utr_or_arn, created_at }: RazorpayRefund
): RecordedRefund => ({
  ...{ refund_id: id, receipt, amount, status, utr_or_arn },
  ...(created_at !== undefined && { created_at }),
})

/** What the answer to a press of Refund says of the payment's refunds, each by Razorpay's id of it. */
export type Telling = Readonly<{
  /** Those that it speaks of, which have gone. */
  told: string[]
  /** What else the press may have been for than what they come to, in paise. */
  amounts: number[]
  /** Those that the operator was asked about, and meant to send another beside. */
  meant: string[]
}>

/**
 * What a payment's data records of its refunds once a press was answered about them. After an answer in
 * words, the amounts that the press may have been for are held (ADR 0198).
 */
export function recordsTold(
  recorded: readonly RecordedRefund[],
  { told, amounts, meant }: Telling,
  inWords: boolean,
  told_at: string
): readonly RecordedRefund[] {
  const spokenOf = recorded.filter(({ refund_id }) => told.includes(refund_id))
  const inAll = spokenOf.reduce((sum, { amount }) => sum + amount, 0)
  return recorded.map((entry) => {
    if (spokenOf.includes(entry)) {
      const held_for = [...new Set([entry.amount, inAll, ...amounts])]
      return { ...entry, told_at, ...(inWords && { held_for }) }
    }
    if (!meant.includes(entry.refund_id)) return entry
    const { held_for: _, ...letGo } = entry
    return letGo
  })
}

/** The refunds that went, and that a press for one of these amounts, in paise, is asked about first. */
export const heldFor = (
  recorded: readonly RecordedRefund[],
  asks: readonly number[]
): readonly RecordedRefund[] =>
  recorded.filter(
    ({ status, held_for }) =>
      status !== "failed" && (held_for ?? []).some((amount) => asks.includes(amount))
  )

/** What an order's own sums say of its refunds, as Query reads them, in rupees. */
export type RefundSums = Readonly<{
  summary?: Readonly<{ pending_difference?: unknown }> | null
  credit_lines?: readonly (Readonly<{ amount: unknown }> | null)[] | null
}>

/** A line of an order. The price, as it was paid, of its pieces that are asked back and aren't here. */
export type ReturnLine = Readonly<{
  return_requested_total?: unknown
  detail?: Readonly<{
    return_received_quantity?: unknown
    return_dismissed_quantity?: unknown
  }> | null
}>

/** What Admin offers to give back, in rupees. */
const offeredBy = ({ summary }: Pick<RefundSums, "summary">) =>
  Math.max(-Number(summary?.pending_difference ?? 0), 0)

/** Whether pieces of an order came back, whole or damaged, and Medusa says that nothing more is owed. */
export function isSettledReturn(sums: RefundSums, lines: readonly (ReturnLine | null)[]): boolean {
  const cameBack = present(lines).some(
    ({ detail }) =>
      Number(detail?.return_received_quantity ?? 0) +
        Number(detail?.return_dismissed_quantity ?? 0) >
      0
  )
  return cameBack && toPaise(offeredBy(sums)) === 0
}

/** Why Admin offers to give back more than the shopper is owed now, in paise. */
export type Offer = Readonly<{
  offered: Paise
  /** What went back before anything was owed. */
  before: Paise
  /** The price of the pieces that a return asks back and that aren't here yet. */
  away: Paise
  /** What is owed now. */
  left: Paise
}>

/**
 * What Admin offers to give back, and how much of that isn't owed, or null when all of it is. Medusa
 * takes a refund off an order's total when nothing was owed yet, such as one for a piece that arrived
 * broken. When that piece comes back it takes the piece's price off a second time, and offers the same
 * money again. It also takes the price off as soon as a piece is asked back, before it is here, but
 * only for whoever reads the order's sums with its totals, as Admin does.
 */
export function offerOf(
  { summary, credit_lines }: RefundSums,
  lines: readonly (ReturnLine | null)[]
): Offer | null {
  const offered = offeredBy({ summary })
  // Less than a paisa is what a refund's own rounding left (ADR 0194): nobody was sent it twice. A line
  // below nought takes back what a later refund turned out to be for (ADR 0191).
  const credited = present(credit_lines)
    .map(({ amount }) => Number(amount))
    .filter((amount) => Math.abs(amount) >= 0.01)
    .reduce((sum, amount) => sum + amount, 0)
  const before = Math.max(credited, 0)
  const away = present(lines).reduce(
    (sum, line) => sum + Number(line.return_requested_total ?? 0),
    0
  )
  if (toPaise(offered) === 0 || toPaise(before + away) === 0) return null
  // Rounded once, as the press is: the thirds of an order, each rounded, are a paisa apart.
  return {
    offered: toPaise(offered),
    before: toPaise(before),
    away: toPaise(away),
    left: toPaise(Math.max(offered - before - away, 0)),
  }
}

/** What `owedNow` and `offerOf` read of an order, for Query: with its totals, as Admin reads what it offers. */
export const OWED_FIELDS = [
  "total",
  "summary.*",
  "credit_lines.amount",
  "items.return_requested_total",
] as const

/** What Medusa says that an order owes its shopper now, in paise, without what it says too much (`offerOf`). */
export function owedNow(sums: RefundSums, lines: readonly (ReturnLine | null)[]): Paise {
  return offerOf(sums, lines)?.left ?? toPaise(offeredBy(sums))
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** How long after a refund was asked for its answer can still be on its way. */
export const ANSWER_WITHIN_MS = 10 * MINUTE_MS
/** How far back the job looks for an order's refunds: a bank can fail one days after it was taken. */
export const REFUND_LOOK_BACK_MS = 30 * DAY_MS
/** The first days, in which the job looks once an hour, and once a day after them. */
const HOURLY_FOR_MS = 3 * DAY_MS
/** A run can start a moment sooner after its five minutes than the one before it (follow-ups.ts). */
const SLACK_MS = 2 * MINUTE_MS
/** How long after the operator was told of a refund that waits they are told again. */
export const TOLD_EVERY_MS = DAY_MS - SLACK_MS

const time = (at: Instant) => new Date(at).getTime()

/** What of an order's refunds isn't at its end yet, each from its own time on. */
export function refundWork(order: RefundOrder): Readonly<{ since: Instant }>[] {
  const work = refundsNotRecorded(order).map(({ refund }) => ({ since: refund.created_at }))
  for (const payment of payingPayments(order)) {
    const rows = present(payment.refunds)
    const recorded = recordedRefunds(payment.data)
    // Its last change is the last press for it. A cancelled order's is asked for again by the job itself.
    const sinceOf = (row: RefundRow) => (isCancelled(order) ? row.created_at : row.updated_at)
    work.push(...rows.filter(asked).map((row) => ({ since: sinceOf(row) })))
    if (payment.provider_id === RAZORPAY) {
      // One of which nothing is short or on its way is at its end.
      const isOnItsWay = (row: RefundRow) =>
        recorded.some(({ receipt, status }) => receipt === receiptOf(row) && status === "pending")
      const open = rows
        .filter(succeeded)
        .filter((row) => isOnItsWay(row) || isBounced(row, recorded))
      work.push(...open.map(({ created_at }) => ({ since: created_at })))
    }
    if (THE_STORES.includes(payment.provider_id) && refundOwed(order.status, [payment]) > 0) {
      // A payment that Razorpay's event added after the cancellation is owed from its own capture.
      const [from, captured] = [order.canceled_at, payment.captured_at]
      const since = from && captured && time(captured) > time(from) ? captured : from
      if (since) work.push({ since })
    }
  }
  return work
}

/** The orders whose refunds the job looks at in this run, the one it left the longest first. */
export function refundsToFinish(
  orders: readonly RefundOrder[],
  looked: ReadonlyMap<string, Date>,
  now: Date
): string[] {
  const at = now.getTime()
  const last = (id: string) => looked.get(id)?.getTime() ?? 0
  return orders
    .filter((order) =>
      refundWork(order).some(({ since }) => {
        const age = at - time(since)
        if (age < ANSWER_WITHIN_MS || age > REFUND_LOOK_BACK_MS) return false
        const again = age > HOURLY_FOR_MS ? DAY_MS : HOUR_MS
        // A look from before this was due was at something else.
        return (
          last(order.id) < time(since) + ANSWER_WITHIN_MS || at - last(order.id) >= again - SLACK_MS
        )
      })
    )
    .map(({ id }) => id)
    .sort((a, b) => last(a) - last(b))
}

/**
 * Whether the job goes on looking at an order's refunds by itself, and so goes on giving back what a cancelled
 * one kept. It finds an order by its cancellation and its refunds of the last 30 days (refund-job.ts), and
 * looks while something of it is no older. A refund that waits for the operator has it look for longer
 * (`ordersToTellOf`).
 */
export function isStillLookedAt(order: RefundOrder, now: Date): boolean {
  const isRecent = (at?: Instant | null) =>
    Boolean(at) && now.getTime() - time(at!) <= REFUND_LOOK_BACK_MS
  const refunds = payingPayments(order).flatMap((payment) => present(payment.refunds))
  const isFound =
    isRecent(order.canceled_at) || refunds.some(({ created_at }) => isRecent(created_at))
  return isFound && refundWork(order).some(({ since }) => isRecent(since))
}

/**
 * The orders of the refunds that wait for the operator which this run looks at, to tell of them again (ADR
 * 0200). It has no end, unlike the job's other looks.
 */
export function ordersToTellOf(
  waiting: readonly Readonly<{ order_id: string; told_at?: Instant | null }>[],
  looked: ReadonlyMap<string, Date>,
  now: Date
): string[] {
  const at = now.getTime()
  return waiting
    .filter(({ order_id, told_at }) => {
      const due = told_at ? time(told_at) + TOLD_EVERY_MS : 0
      const last = looked.get(order_id)?.getTime() ?? 0
      // A look since it was due told of nothing, as when Razorpay was away. It waits an hour.
      return at >= due && (last < due || at - last >= HOUR_MS - SLACK_MS)
    })
    .map(({ order_id }) => order_id)
}

/** What a payment of a cancelled order still has to give back, exactly as Medusa counts it, in rupees. */
export function leftInRupees(payment: RefundPayment): number {
  const total = (rows: readonly Readonly<{ amount: unknown }>[]) =>
    rows.reduce((sum, { amount }) => sum + Number(amount), 0)
  return total(present(payment.captures)) - total(present(payment.refunds).filter(succeeded))
}

export const isCancelled = ({ status }: Pick<RefundOrder, "status">) =>
  status === OrderStatus.CANCELED
export { leftOf }
