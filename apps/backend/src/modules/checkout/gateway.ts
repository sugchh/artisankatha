import type { RefundStatus } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import { razorpayAccount } from "../razorpay/account"
import { RazorpayError, type RazorpayApi, type RazorpayRefund } from "../razorpay/client"
import { matchingPayments, refundOnce } from "../razorpay/payments"
import type { RazorpayAccount } from "../razorpay/service"

// The checkout's calls to the payment gateway (ADR 0137, ADR 0138): settle's read of the payments
// of an attempt's Razorpay order, made before any order is, so Medusa holds no payment until the
// hold and the paid contents have been checked; the refund of a payment the store can't honour,
// under the attempt's one receipt at optimum speed; and the job's two reads, whether an expired
// attempt's order has any payment at all (none for a day gives it up) and how a pending refund
// stands. All go through the store's Razorpay account, since Medusa's payment module has no read
// of a provider's payment that makes nothing. A cash attempt never reads the gateway: it is paid
// when its order is placed.

/** A refund as the attempt records it: Razorpay's id, its status, and the bank's reference once there is one. */
export type GatewayRefund = Readonly<{
  refund_id: string
  status: RefundStatus
  utr_or_arn: string | null
}>

/**
 * The ids of the payments of the attempt's Razorpay order that pay its amount in its currency, the
 * one to take first (captured before authorized, each in the order they were made), or
 * "unavailable" while Razorpay can't be read: settle then leaves the attempt as it stands, to be
 * asked again.
 */
export async function findGatewayPayments(
  attempt: Readonly<{ razorpay_order_id: string | null; amount_paise: number; currency: string }>,
  account: RazorpayAccount | null = razorpayAccount() ?? null
): Promise<readonly string[] | "unavailable"> {
  const orderId = attempt.razorpay_order_id
  if (!orderId) return []
  const expected = { order_id: orderId, amount: attempt.amount_paise, currency: attempt.currency }
  return readGateway(account, async (api) =>
    matchingPayments(await api.orderPayments(orderId), expected).map((payment) => payment.id)
  )
}

/**
 * Refunds the attempt's payment under its receipt, the whole amount at optimum speed, with the
 * attempt's id in the notes. The same receipt never refunds twice: a refund Razorpay already holds
 * under it is answered instead, unless Razorpay failed it. Throws when the attempt names no payment
 * or receipt, when the store has no Razorpay account, and when Razorpay refuses or can't be asked.
 */
export async function refundGatewayPayment(
  attempt: Readonly<{
    id: string
    razorpay_payment_id: string | null
    amount_paise: number
    refund_receipt: string | null
  }>,
  account: RazorpayAccount | null = razorpayAccount() ?? null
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
  if (!account) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Razorpay is not configured: set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET"
    )
  }
  const refund = await refundOnce(account.api, paymentId, {
    amount: attempt.amount_paise,
    receipt,
    notes: { attempt_id: attempt.id },
  })
  return gatewayRefundOf(refund)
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

function gatewayRefundOf(refund: RazorpayRefund): GatewayRefund {
  return { refund_id: refund.id, status: refund.status, utr_or_arn: refund.utr_or_arn }
}
