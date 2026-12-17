import { razorpayAccount } from "../razorpay/account"
import { RazorpayError } from "../razorpay/client"
import { matchingPayments } from "../razorpay/payments"
import type { RazorpayAccount } from "../razorpay/service"

// Settle's read of the payment gateway (ADR 0137): the payments of an attempt's Razorpay order,
// read before any order is made, so Medusa holds no payment until the hold and the paid contents
// have been checked. It goes through the store's Razorpay account, since Medusa's payment module
// has no read of a provider's payment that makes nothing. A cash attempt never reads the gateway:
// it is paid when its order is placed. The refund of a payment the store can't honour comes with
// slice 62.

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
  if (!attempt.razorpay_order_id) return []
  if (!account) return "unavailable"
  let payments
  try {
    payments = await account.api.orderPayments(attempt.razorpay_order_id)
  } catch (error) {
    if (error instanceof RazorpayError) return "unavailable"
    throw error
  }
  const expected = {
    order_id: attempt.razorpay_order_id,
    amount: attempt.amount_paise,
    currency: attempt.currency,
  }
  return matchingPayments(payments, expected).map((payment) => payment.id)
}
