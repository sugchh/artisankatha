import { paise, type Paise } from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"

import {
  RazorpayError,
  type RazorpayApi,
  type RazorpayPayment,
  type RazorpayRefund,
} from "./client"
import type { RazorpayAccount } from "./service"

/** A refund as `refundPayment` records it in the payment's data, in paise. */
export const RecordedRefund = z.object({
  refund_id: z.string(),
  receipt: z.string(),
  amount: z.number().int(),
  status: z.string(),
  utr_or_arn: z.string().nullable(),
})

/** Every refund a payment's data records, or none when the data holds anything else. */
const RecordedRefunds = z.array(RecordedRefund).catch([])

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
 * Refunds a payment once for each receipt. Medusa's id for the refund is the receipt, so when
 * Razorpay's answer was lost and Medusa asks again, Razorpay's refund under that receipt is taken
 * and no second one is made. A refund that failed gave the money back to the store, so it doesn't
 * count.
 */
export async function refundOnce(
  api: RazorpayApi,
  paymentId: string,
  refund: Readonly<{ amount: number; receipt: string; notes: Readonly<Record<string, string>> }>
): Promise<RazorpayRefund> {
  const made = (await api.paymentRefunds(paymentId)).find(
    ({ receipt, status }) => receipt === refund.receipt && status !== "failed"
  )
  return made ?? (await api.refund(paymentId, { ...refund, speed: "optimum" }))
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
  const recorded = RecordedRefunds.parse(record["refunds"])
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
