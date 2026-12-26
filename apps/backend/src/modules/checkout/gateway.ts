import type { RefundStatus } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import { razorpayAccount } from "../razorpay/account"
import { RazorpayError, type RazorpayApi, type RazorpayRefund } from "../razorpay/client"
import { RefundUnanswered, isTheRefundOf, matchingPayments, refundOnce } from "../razorpay/payments"
import type { RazorpayAccount } from "../razorpay/service"

// The checkout's calls to the payment gateway (ADR 0137, ADR 0138, ADR 0190): settle's read of the
// payments of an attempt's Razorpay order, made before any order is, so Medusa holds no payment
// until the hold and the paid contents have been checked; the capture of a payment that Razorpay
// only authorized, once those checks passed; the refund of a payment the store can't honour, under
// the attempt's one receipt at optimum speed; and the job's two reads, whether an expired attempt's
// order has any payment at all (none for a day gives it up) and how a pending refund stands. All go
// through the store's Razorpay account, since Medusa's payment module has no read of a provider's
// payment that makes nothing. A cash attempt never reads the gateway: it is paid when its order is
// placed.

/** A refund as the attempt records it: Razorpay's id, its status, and the bank's reference once there is one. */
export type GatewayRefund = Readonly<{
  refund_id: string
  status: RefundStatus
  utr_or_arn: string | null
}>

/** An attempt as the reads of its Razorpay order's payments need it. */
type PaidFor = Readonly<{
  razorpay_order_id: string | null
  amount_paise: number
  currency: string
}>

/** What became of the money on an attempt's Razorpay order, from one read of its payments. */
export type GatewayMoney = Readonly<{
  /**
   * The payments Razorpay holds that pay the attempt's amount in its currency, the one to take first:
   * captured before authorized, each in the order they were made.
   */
  paying: readonly Readonly<{ id: string; captured: boolean }>[]
  /** The payments it holds of any other amount or currency. They pay for nothing. */
  unmatched: readonly string[]
  /** The payments that paid for the attempt and whose whole amount went back, the newest first. */
  returned: readonly string[]
}>

const NO_MONEY: GatewayMoney = { paying: [], unmatched: [], returned: [] }

/**
 * What Razorpay holds for an attempt and what it gave back, or "unavailable" while Razorpay can't be
 * read: settle then leaves the attempt as it stands, to be asked again. A payment that failed, or
 * that still waits for the bank, is none of them.
 */
export async function readGatewayMoney(
  attempt: PaidFor,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<GatewayMoney | "unavailable"> {
  const orderId = attempt.razorpay_order_id
  if (!orderId) return NO_MONEY
  const expected = { order_id: orderId, amount: attempt.amount_paise, currency: attempt.currency }
  return readGateway(account, async (api) => {
    const payments = (await api.orderPayments(orderId)).filter((one) => one.order_id === orderId)
    const paying = matchingPayments(payments, expected)
    const held = payments.filter(({ status }) => status === "captured" || status === "authorized")
    return {
      paying: paying.map(({ id, status }) => ({ id, captured: status === "captured" })),
      unmatched: held.filter((payment) => !paying.includes(payment)).map(({ id }) => id),
      returned: payments
        .filter(({ status, amount }) => status === "refunded" && amount === attempt.amount_paise)
        .map(({ id }) => id)
        .reverse(),
    }
  })
}

/** The ids of the payments that pay for the attempt (`readGatewayMoney`), the one to take first. */
export async function findGatewayPayments(
  attempt: PaidFor,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<readonly string[] | "unavailable"> {
  const money = await readGatewayMoney(attempt, account)
  return money === "unavailable" ? money : money.paying.map(({ id }) => id)
}

/**
 * When a payment was made at Razorpay, to the second: when the shopper paid, whenever the store hears
 * of it. Throws while Razorpay can't be read.
 */
export async function readPaidAt(
  paymentId: string,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<Date> {
  if (!account) throw notConfigured()
  return new Date((await account.api.payment(paymentId)).created_at * 1000)
}

/**
 * Takes the money of a payment that Razorpay only authorized (ADR 0190). Whether Razorpay captures by
 * itself is a setting of the account, and one that it doesn't goes back to the shopper after some
 * days. A capture that Razorpay made by itself meanwhile, or whose answer was lost, is found by
 * reading the payment again. Throws while the money isn't taken, in Razorpay's words.
 */
export async function captureGatewayPayment(
  attempt: Readonly<{ amount_paise: number }>,
  paymentId: string,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<void> {
  if (!account) throw notConfigured()
  await capture(account.api, paymentId, attempt.amount_paise)
}

async function capture(api: RazorpayApi, paymentId: string, amount: number): Promise<void> {
  try {
    await api.capture(paymentId, amount, "INR")
  } catch (error) {
    if (!(error instanceof RazorpayError)) throw error
    const payment = await api.payment(paymentId).catch(() => null)
    if (payment?.status !== "captured") throw error
  }
}

/**
 * The refund that gave a payment's whole amount back, whoever asked for it, but for one that Razorpay
 * failed. Null when the money, or a part of it, is still the store's, or "unavailable" while Razorpay
 * can't be read.
 */
export async function readReturn(
  attempt: Readonly<{ amount_paise: number }>,
  paymentId: string,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<GatewayRefund | null | "unavailable"> {
  return readGateway(account, async (api) => {
    const made = standing(await api.paymentRefunds(paymentId))
    const refund = amountOf(made) >= attempt.amount_paise ? lastToArrive(made) : undefined
    return refund ? gatewayRefundOf(refund) : null
  })
}

/** The refunds that Razorpay made or is making: one that failed gave the store its money back. */
const standing = (refunds: readonly RazorpayRefund[]) =>
  refunds.filter(({ status }) => status !== "failed")

const amountOf = (refunds: readonly RazorpayRefund[]) =>
  refunds.reduce((sum, { amount }) => sum + amount, 0)

/** Of several refunds that gave a payment back between them, one still on its way, while one is. */
const lastToArrive = (refunds: readonly RazorpayRefund[]) =>
  refunds.find(({ status }) => status === "pending") ?? refunds[0]

/** An attempt as the refund of its payment needs it. */
type Refundable = Readonly<{
  id: string
  razorpay_payment_id: string | null
  amount_paise: number
  refund_receipt: string | null
}>

/**
 * Refunds the attempt's payment under its receipt, the whole amount at optimum speed, with the
 * attempt's id in the notes. The same receipt never refunds twice: a refund Razorpay already holds
 * under it is answered instead, unless Razorpay failed it. One that failed is made again, so this is the
 * operator's (refund-attempt), and the store's own is `refundUnlessFailed`.
 *
 * Razorpay never gives back more than it took, so its refusal is where another hand shows (ADR 0190),
 * such as Medusa's after a making that failed, or the operator's in Razorpay's dashboard: what is left
 * is then refunded, and with nothing left the refund that stands is the answer. It also refuses to
 * refund a payment that is only authorized. That one is captured first, and then goes back at once
 * and not after Razorpay's own days.
 *
 * Throws when the attempt names no payment or receipt, when the store has no Razorpay account, and
 * when Razorpay refuses for any other reason or can't be asked.
 */
export async function refundGatewayPayment(
  attempt: Refundable,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<GatewayRefund> {
  return giveBack(attempt, account)
}

/** Stops a refund before it is made, with the one that is its answer. */
class NotAgain extends Error {
  constructor(readonly refund: RazorpayRefund) {
    super(`Razorpay failed refund ${refund.id} of this payment`)
  }
}

/**
 * The refund as the store asks for it by itself (ADR 0200): as `refundGatewayPayment`, but none is made
 * once Razorpay took one and failed it. Whether that one can still arrive is for Razorpay to say, and
 * nobody can take a second one back. The answer is then the one that failed, or the one that gave the
 * payment's whole amount back since, as when the operator made it in Razorpay's dashboard.
 */
export async function refundUnlessFailed(
  attempt: Refundable & Readonly<{ refund_id: string | null }>,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<GatewayRefund> {
  const { refund_id: known, refund_receipt: receipt, amount_paise } = attempt
  const stopOnceTaken = async (held: readonly RazorpayRefund[]) => {
    const isIts = (one: RazorpayRefund) =>
      one.id === known || (receipt !== null && isTheRefundOf(receipt, one))
    const taken = held.find(isIts)
    if (!taken && !known) return
    if (!taken) throw new RefundUnanswered()
    const made = standing(held)
    const whole = amountOf(made) >= amount_paise ? lastToArrive(made) : undefined
    throw new NotAgain(whole ?? taken)
  }
  try {
    return await giveBack(attempt, account, stopOnceTaken)
  } catch (error) {
    if (error instanceof NotAgain) return gatewayRefundOf(error.refund)
    throw error
  }
}

async function giveBack(
  attempt: Refundable,
  account: RazorpayAccount | null,
  beforeMaking?: (held: readonly RazorpayRefund[]) => Promise<void>
): Promise<GatewayRefund> {
  const { razorpay_payment_id: paymentId, refund_receipt: receipt } = attempt
  if (!paymentId) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Attempt ${attempt.id} names no Razorpay payment to refund`
    )
  }
  if (!receipt) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Attempt ${attempt.id} has no refund receipt yet`
    )
  }
  if (!account) throw notConfigured()
  const { api } = account
  const notes = { attempt_id: attempt.id }
  const refund = async (amount: number) => {
    const wanted = { amount, receipt, speed: "optimum", notes } as const
    return gatewayRefundOf(await refundOnce(api, paymentId, wanted, beforeMaking))
  }
  try {
    return await refund(attempt.amount_paise)
  } catch (error) {
    if (!(error instanceof RazorpayError) || error.kind !== "refused") throw error
    if ((await api.payment(paymentId)).status === "authorized") {
      await capture(api, paymentId, attempt.amount_paise)
      return refund(attempt.amount_paise)
    }
    const made = standing(await api.paymentRefunds(paymentId))
    const last = lastToArrive(made)
    if (!last) throw error
    const left = attempt.amount_paise - amountOf(made)
    return left > 0 ? refund(left) : gatewayRefundOf(last)
  }
}

/**
 * Whether the attempt's Razorpay order has any payment at all, a failed one included, or
 * "unavailable" while Razorpay can't be read. An attempt without a Razorpay order, a cash one, has
 * none.
 */
export async function hasGatewayPayment(
  attempt: Readonly<{ razorpay_order_id: string | null }>,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<boolean | "unavailable"> {
  const orderId = attempt.razorpay_order_id
  if (!orderId) return false
  return readGateway(account, async (api) => (await api.orderPayments(orderId)).length > 0)
}

/**
 * Whether the attempt's Razorpay order has a payment that can still pay for it: one that the bank hasn't
 * answered yet, or whose money Razorpay holds. True too while Razorpay can't be read, since there may be
 * one.
 */
export async function mayBePaid(
  attempt: Readonly<{ razorpay_order_id: string | null }>,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<boolean> {
  const orderId = attempt.razorpay_order_id
  if (!orderId) return false
  const payments = await readGateway(account, async (api) => api.orderPayments(orderId))
  if (payments === "unavailable") return true
  const over = ["failed", "refunded"]
  return payments.some(({ order_id, status }) => order_id === orderId && !over.includes(status))
}

/**
 * The attempt's refund as Razorpay holds it now, found by its id among the payment's refunds; null
 * when Razorpay holds no refund of that id, or "unavailable" while Razorpay can't be read.
 */
export async function readGatewayRefund(
  attempt: Readonly<{ razorpay_payment_id: string | null; refund_id: string | null }>,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<GatewayRefund | null | "unavailable"> {
  const { razorpay_payment_id: paymentId, refund_id: refundId } = attempt
  if (!paymentId || !refundId) return null
  return readGateway(account, async (api) => {
    const refund = (await api.paymentRefunds(paymentId)).find(({ id }) => id === refundId)
    return refund ? gatewayRefundOf(refund) : null
  })
}

/** A read of Razorpay, or "unavailable" while it can't be read or the store has no account. */
async function readGateway<T>(
  account: RazorpayAccount | null,
  read: (api: RazorpayApi) => Promise<T>
): Promise<T | "unavailable"> {
  if (!account) return "unavailable"
  try {
    return await read(account.api)
  } catch (error) {
    if (error instanceof RazorpayError) return "unavailable"
    throw error
  }
}

function notConfigured(): MedusaError {
  return new MedusaError(
    MedusaError.Types.UNEXPECTED_STATE,
    "Razorpay is not configured: set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET"
  )
}

function gatewayRefundOf(refund: RazorpayRefund): GatewayRefund {
  return { refund_id: refund.id, status: refund.status, utr_or_arn: refund.utr_or_arn }
}
