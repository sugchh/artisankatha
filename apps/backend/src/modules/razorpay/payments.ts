import { paise, type Paise } from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"

import {
  RazorpayError,
  type RazorpayApi,
  type RazorpayPayment,
  type RazorpayRefund,
  type RefundSpeed,
} from "./client"
import type { RazorpayAccount } from "./service"

/** A refund as `refundPayment` records it in the payment's data, in paise. */
export const RecordedRefund = z.object({
  refund_id: z.string(),
  receipt: z.string(),
  amount: z.number().int(),
  status: z.string(),
  utr_or_arn: z.string().nullable(),
  /** When Razorpay made it, in seconds, by its own clock. */
  created_at: z.number().optional(),
  /** When a press of Admin's Refund was answered about it, if one was (lib/order-refunds.ts). */
  told_at: z.string().optional(),
  /**
   * The amounts, in paise, that a press is asked about since that answer was in words. They stay until the
   * operator sends another on purpose (`heldFor`, lib/refund-work.ts).
   */
  held_for: z.array(z.number().int()).optional(),
})

export type RecordedRefund = z.infer<typeof RecordedRefund>

/** Every refund a payment's data records, or none when the data holds anything else. */
const RecordedRefunds = z.array(RecordedRefund).catch([])
export const recordedRefunds = (data: unknown): RecordedRefund[] =>
  RecordedRefunds.parse((data as Readonly<{ refunds?: unknown }> | null | undefined)?.refunds)

/** The Razorpay order a session pays for: its id, and its amount in paise. */
export type ExpectedPayment = Readonly<{ order_id: string; amount: number; currency: string }>

/** True when Razorpay holds the payment's money: captured, or authorized before its capture. */
function isPaid({ status }: RazorpayPayment): boolean {
  return status === "captured" || status === "authorized"
}

/** Why a payment doesn't pay for the order, or null when it does. */
export function paymentMismatch(
  payment: RazorpayPayment,
  expected: ExpectedPayment
): string | null {
  if (payment.order_id !== expected.order_id) {
    return "The Razorpay payment does not belong to this order"
  }
  if (payment.amount !== expected.amount) {
    return "The Razorpay payment's amount does not match the order"
  }
  if (payment.currency.toUpperCase() !== expected.currency.toUpperCase()) {
    return "The Razorpay payment's currency does not match the order"
  }
  return null
}

/**
 * The payments that pay for the order, the one to take first: the captured ones, then the
 * authorized ones, each in the order they were made.
 */
export function matchingPayments(
  payments: readonly RazorpayPayment[],
  expected: ExpectedPayment
): RazorpayPayment[] {
  const paying = payments.filter((one) => isPaid(one) && !paymentMismatch(one, expected))
  return [
    ...paying.filter(({ status }) => status === "captured"),
    ...paying.filter(({ status }) => status !== "captured"),
  ]
}

/**
 * The payment that pays for the order: the first captured one, or else the first authorized one,
 * in the order they were made. When none pays, the reason a paid one doesn't, or null when nothing
 * was paid at all.
 */
export function choosePayment(
  payments: readonly RazorpayPayment[],
  expected: ExpectedPayment
): { payment: RazorpayPayment } | { mismatch: string | null } {
  const [payment] = matchingPayments(payments, expected)
  if (payment) return { payment }
  const paid = payments.filter(isPaid)
  return { mismatch: paid.map((one) => paymentMismatch(one, expected)).find(Boolean) ?? null }
}

/**
 * Razorpay didn't answer when a refund was asked for, or answered that one is under way, and its list
 * doesn't show it: it may still go. What asked for it must not say that it failed, and asks again under
 * the same receipt alone.
 */
export class RefundUnanswered extends RazorpayError {
  constructor() {
    super("unavailable", "Razorpay gave no clear answer when it was asked for the refund")
    this.name = "RefundUnanswered"
  }
}

/** The code of the error that the provider throws for it, which Medusa's workflows keep. */
export const REFUND_UNANSWERED = "refund_unanswered"
/** The code of Razorpay's own no to a refund: nothing went. */
export const REFUND_REFUSED = "refund_refused"
/** The code of a refund that was never asked for, since Razorpay's list couldn't be read before it. */
export const REFUND_NOT_ASKED = "refund_not_asked"
/** The code of the provider's refusal to send money beside a refund that the store has no row of. */
export const REFUND_UNRECORDED = "refund_unrecorded"

/** What is known of the money when a refund failed at Razorpay. */
export function refundCodeOf(error: RazorpayError): string {
  if (error instanceof RefundUnanswered) return REFUND_UNANSWERED
  return error.kind === "refused" ? REFUND_REFUSED : REFUND_NOT_ASKED
}

/** Whether Razorpay holds a refund under a receipt, or under the same one with a number (refundOnce). */
function isUnder(receipt: string, refund: Pick<RazorpayRefund, "receipt">): boolean {
  const [own, theirs] = [receipt, refund.receipt ?? ""]
  return (
    theirs === own || (theirs.startsWith(`${own}_`) && /^\d+$/.test(theirs.slice(own.length + 1)))
  )
}

/** Whether a key is Razorpay's own id of a refund, which the store takes over and never makes. */
export const isRefundId = (key: string): boolean => key.startsWith("rfnd_")

/** Whether a refund at Razorpay is the one that the store asked for, or took over, under a key. */
export const isTheRefundOf = (
  key: string,
  refund: Pick<RazorpayRefund, "id" | "receipt">
): boolean => refund.id === key || isUnder(key, refund)

/** A refund that Razorpay holds already, by its id. Nothing is made when it isn't there. */
export async function takeRefund(
  api: RazorpayApi,
  paymentId: string,
  refundId: string
): Promise<RazorpayRefund> {
  const held = await api.paymentRefunds(paymentId)
  const refund = held.find(({ id, status }) => id === refundId && status !== "failed")
  if (!refund) throw new RazorpayError("refused", `Razorpay holds no refund ${refundId} to record`)
  return refund
}

/**
 * Razorpay's no to a refund while another is on its way, which takes it some 2 seconds. A duplicate is
 * its word that it has one under the receipt, or is making it. The other comes when two refunds of a
 * payment meet in the same moment, and one of them is made.
 */
const ANOTHER_IS_THERE = /duplicate receipt|invalid request sent/i

/**
 * Refunds a payment once for each receipt. Medusa's id for the refund is the receipt, so when
 * Razorpay's answer was lost and Medusa asks again, Razorpay's refund under that receipt is taken
 * and no second one is made. A refund that failed gave the money back to the store, so it doesn't
 * count.
 *
 * With no answer, or a refusal, Razorpay is asked for its list again before anything is said (ADR 0191):
 * the refund found there is the answer. A timeout whose refund isn't there says neither that it went nor
 * that it didn't (`RefundUnanswered`), and so does a refusal beside another that is on its way. A busy
 * Razorpay that turned the refund away unread made none, when its list says so too.
 *
 * Once Razorpay says that the refund under a receipt failed, the next goes under the receipt with the
 * number of the try. Razorpay takes a receipt once, and nobody could learn whether one that failed
 * frees its receipt: test mode never fails a refund.
 *
 * `besides` names the refunds under the receipt, by Razorpay's ids, that went for another part of it and
 * that the caller has counted: none of them is this one.
 *
 * It goes at normal speed, unless the payment made no order: that one's caller asks for `optimum` (ADR
 * 0199). One that is found under its receipt keeps the speed that it was made with.
 *
 * `beforeMaking` is told what Razorpay holds just before a refund is made, and stops it by throwing.
 */
export async function refundOnce(
  api: RazorpayApi,
  paymentId: string,
  {
    speed = "normal",
    besides = [],
    ...refund
  }: Readonly<{
    amount: number
    receipt: string
    notes: Readonly<Record<string, string>>
    speed?: RefundSpeed
    besides?: readonly string[]
  }>,
  beforeMaking: (held: readonly RazorpayRefund[]) => Promise<void> = async () => {}
): Promise<RazorpayRefund> {
  const under = (one: RazorpayRefund) => isUnder(refund.receipt, one)
  const madeIn = (held: readonly RazorpayRefund[]) =>
    held.find((one) => under(one) && one.status !== "failed" && !besides.includes(one.id))

  const held = await api.paymentRefunds(paymentId)
  const made = madeIn(held)
  if (made) return made
  await beforeMaking(held)

  const tries = held.filter(under).length
  const receipt = tries > 0 ? `${refund.receipt}_${tries + 1}` : refund.receipt
  try {
    return await api.refund(paymentId, { ...refund, receipt, speed })
  } catch (error) {
    if (!(error instanceof RazorpayError)) throw error
    const now = await api.paymentRefunds(paymentId).catch(() => null)
    const landed = now && madeIn(now)
    if (landed) return landed
    const unheard = error.kind === "unavailable" && !(error.turnedAway && now)
    if (unheard || ANOTHER_IS_THERE.test(error.message)) throw new RefundUnanswered()
    throw error
  }
}

/** A refund as Razorpay holds it, shown in Admin: its amount, Razorpay's word for it, and the bank's reference. */
type ShownRefund = Readonly<{ amount_paise: Paise; status: string; utr_or_arn: string | null }>

/** What Admin shows of a payment the provider recorded: the Razorpay payment, and each refund of it. */
export type RecordedPayment = Readonly<{
  payment_id: string | null
  refunds: readonly ShownRefund[]
}>

/**
 * A payment's data read back for the Order operations widget (ADR 0141): the Razorpay payment's id
 * and each refund the provider recorded, with the status and UTR or ARN that Razorpay holds now,
 * from one read of the payment's refunds. A refund Razorpay doesn't hold keeps what was recorded
 * when it was made, and so does every refund while Razorpay can't be read, which the client's log
 * line names, or while the store has no Razorpay account. Refunds that don't read as the provider
 * writes them read as none, and so does a cash payment's data.
 */
export async function readRecordedPayment(
  data: unknown,
  account: RazorpayAccount | null
): Promise<RecordedPayment> {
  const record = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {}
  const paymentId = record["razorpay_payment_id"]
  const payment_id = typeof paymentId === "string" && paymentId !== "" ? paymentId : null
  const recorded = recordedRefunds(record)
  const atRazorpay =
    payment_id && account && recorded.length > 0
      ? await refundsAtRazorpay(account.api, payment_id)
      : []
  return {
    payment_id,
    refunds: recorded.map((refund): ShownRefund => {
      const now = atRazorpay.find(({ id }) => id === refund.refund_id)
      return {
        amount_paise: paise(refund.amount),
        status: now?.status ?? refund.status,
        utr_or_arn: now ? now.utr_or_arn : refund.utr_or_arn,
      }
    }),
  }
}

/** The payment's refunds at Razorpay, or none while Razorpay can't be read. Any other failure passes on. */
async function refundsAtRazorpay(
  api: RazorpayApi,
  paymentId: string
): Promise<readonly RazorpayRefund[]> {
  try {
    return await api.paymentRefunds(paymentId)
  } catch (error) {
    if (error instanceof RazorpayError) return []
    throw error
  }
}
