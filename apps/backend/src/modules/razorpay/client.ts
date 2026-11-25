import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

/** The store's Razorpay account. The key's id is public, and its secret never leaves the backend. */
export type RazorpayKeys = Readonly<{ keyId: string; keySecret: string }>

const API = "https://api.razorpay.com/v1"
const TIMEOUT_MS = 10_000

// What the store reads of Razorpay's answers. Everything else is dropped here, so the payer's
// email, phone and UPI id reach neither Medusa's database nor a log. Amounts are in paise.
const Order = z.object({
  id: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  receipt: z.string().nullable(),
})
const Payment = z.object({
  id: z.string(),
  order_id: z.string().nullable(),
  amount: z.number().int(),
  currency: z.string(),
  status: z.enum(["created", "authorized", "captured", "refunded", "failed"]),
})
const Payments = z.object({ items: z.array(Payment) })
const Refund = z.object({ id: z.string(), status: z.string() })

export type RazorpayOrder = z.infer<typeof Order>
export type RazorpayPayment = z.infer<typeof Payment>

/** The calls that the store makes to Razorpay. */
export function razorpayClient({ keyId, keySecret }: RazorpayKeys) {
  const key = Buffer.from(`${keyId}:${keySecret}`).toString("base64")

  /** Asks once. A failure names the call and the status, and never the key or Razorpay's words. */
  async function ask<T>(call: string, answer: z.ZodType<T>, path: string, body?: object) {
    const response = await fetch(`${API}${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Basic ${key}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => null)
    const read = response?.ok ? answer.safeParse(await response.json().catch(() => null)) : null
    if (!read?.success) {
      const why = response ? `answered ${response.status}` : "didn't answer"
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `Razorpay ${why} to ${call}.`)
    }
    return read.data
  }

  return {
    createOrder: (order: Readonly<{ amount: number; currency: "INR"; receipt?: string }>) =>
      ask("create an order", Order, "/orders", order),

    order: (orderId: string) => ask("read an order", Order, `/orders/${orderId}`),

    /** Every payment that was tried on the order, the failed ones too. */
    orderPayments: async (orderId: string) =>
      (await ask("list an order's payments", Payments, `/orders/${orderId}/payments`)).items,

    capture: (payment: RazorpayPayment) => {
      const { id, amount, currency } = payment
      return ask("capture a payment", Payment, `/payments/${id}/capture`, { amount, currency })
    },

    refund: (paymentId: string, refund: Readonly<{ amount: number; receipt?: string }>) =>
      ask("refund a payment", Refund, `/payments/${paymentId}/refund`, refund),
  }
}
