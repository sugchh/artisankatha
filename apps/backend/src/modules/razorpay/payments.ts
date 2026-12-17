import type { RazorpayApi, RazorpayPayment, RazorpayRefund } from "./client"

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
