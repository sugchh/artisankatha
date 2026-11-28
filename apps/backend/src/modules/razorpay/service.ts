import { toPaise } from "@artisankatha/shared"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  BigNumberInput,
  CapturePaymentInput,
  CapturePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import {
  AbstractPaymentProvider,
  MathBN,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { isSigned } from "./signature"
import {
  razorpayClient,
  type RazorpayKeys,
  type RazorpayOrder,
  type RazorpayPayment,
} from "./client"

// What a payment session keeps. A shopper's browser can read it, so it holds no secret.
// `client` is what the browser wrote through Medusa, and nothing in it is true until it's checked.
const Session = z.object({
  key_id: z.string(),
  razorpay_order_id: z.string().regex(/^order_\w+$/),
  amount: z.number().int(),
  currency: z.literal("INR"),
  razorpay_payment_id: z.string().optional(),
  client: z
    .object({ razorpay_payment_id: z.string().max(40), razorpay_signature: z.string().max(64) })
    .optional(),
})
type Session = z.infer<typeof Session>

/** True when this payment is for this order, whole, and Razorpay holds the money. */
function pays(payment: RazorpayPayment, order: RazorpayOrder): boolean {
  return (
    payment.order_id === order.id &&
    payment.amount === order.amount &&
    payment.currency === order.currency &&
    (payment.status === "captured" || payment.status === "authorized")
  )
}

/** An amount of Medusa's, in rupees, as whole paise, by the shared rule that the pages use too. */
function paiseOf(rupees: BigNumberInput): number {
  return toPaise(MathBN.convert(rupees).toFixed())
}

/** Reads what a session keeps. Data of another shape stops here. */
function sessionOf(data: Record<string, unknown> | undefined): Session {
  const read = Session.safeParse(data)
  if (read.success) return read.data
  throw new MedusaError(MedusaError.Types.INVALID_DATA, "This payment session isn't Razorpay's.")
}

/** Razorpay as a way to pay. Medusa calls these methods, and they call Razorpay. */
export default class RazorpayProvider extends AbstractPaymentProvider<RazorpayKeys> {
  static identifier = "razorpay"

  private readonly keys: RazorpayKeys
  private readonly razorpay: ReturnType<typeof razorpayClient>

  /** Stops the backend's start when the key isn't a test key: no real money moves in this store. */
  static validateOptions(options: Record<string, unknown>): void {
    const { keyId, keySecret } = options
    if (typeof keyId === "string" && keyId.startsWith("rzp_test_") && keySecret) return
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Razorpay needs a test key: an id that starts with rzp_test_, and its secret."
    )
  }

  constructor(container: Record<string, unknown>, keys: RazorpayKeys) {
    super(container, keys)
    this.keys = keys
    this.razorpay = razorpayClient(keys)
  }

  /** Asks Razorpay for an order of the session's amount, which Medusa worked out from the cart. */
  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    // The session's id. Razorpay refuses a second order with the same receipt.
    const receipt = input.context?.idempotency_key
    const price = { amount: paiseOf(input.amount), currency: "INR" as const }
    const { id } = await this.razorpay.createOrder({ ...price, receipt })
    const data: Session = { key_id: this.keys.keyId, razorpay_order_id: id, ...price }
    return { id, status: PaymentSessionStatus.PENDING, data }
  }

  /** Decides whether the order is paid. Medusa asks when it turns the cart into an order. */
  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const session = sessionOf(input.data)
    const claim = session.client
    if (claim && !isSigned(session.razorpay_order_id, claim, this.keys.keySecret)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Razorpay didn't sign this payment.")
    }
    const [order, payments] = await Promise.all([
      this.razorpay.order(session.razorpay_order_id),
      this.razorpay.orderPayments(session.razorpay_order_id),
    ])
    // The receipt is the session's id, from Medusa. The session's data can hold what a browser sent.
    const sessionId = input.context?.idempotency_key
    if (!sessionId || order.receipt !== sessionId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order is of another session.")
    }
    const paid = payments.filter((payment) => pays(payment, order))
    const payment = paid.find(({ status }) => status === "captured") ?? paid[0]
    if (!payment) {
      const why = "Razorpay holds no payment for this order."
      throw new MedusaError(MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR, why)
    }
    const { CAPTURED, AUTHORIZED } = PaymentSessionStatus
    const status = payment.status === "captured" ? CAPTURED : AUTHORIZED
    return { status, data: { ...session, razorpay_payment_id: payment.id } }
  }

  /** Takes the money that Razorpay holds. Razorpay may have taken it by itself, so this asks first. */
  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const session = sessionOf(input.data)
    const payments = await this.razorpay.orderPayments(session.razorpay_order_id)
    const held: RazorpayPayment | undefined = payments.find(
      ({ id }) => id === session.razorpay_payment_id
    )
    if (!held) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Razorpay has no such payment.")
    }
    if (held.status !== "captured") await this.razorpay.capture(held)
    return { data: session }
  }

  /** Gives money back. Medusa's id for the refund is the receipt, so Razorpay makes it once. */
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const session = sessionOf(input.data)
    if (!session.razorpay_payment_id) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Nothing was paid, so nothing goes back."
      )
    }
    const receipt = input.context?.idempotency_key
    const refund = { amount: paiseOf(input.amount), receipt }
    await this.razorpay.refund(session.razorpay_payment_id, refund)
    return { data: session }
  }

  /** Keeps what the browser wrote. A Razorpay order's amount never changes: a new bag, a new session. */
  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const session = sessionOf(input.data)
    if (paiseOf(input.amount) !== session.amount) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A Razorpay order keeps its amount.")
    }
    return { data: session }
  }

  // Razorpay has nothing to undo here. It gives back a payment that nobody captures, by itself.
  async cancelPayment({ data }: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return { data }
  }

  async deletePayment({ data }: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data }
  }

  async retrievePayment({ data }: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return { data }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    return this.authorizePayment(input)
  }

  /** Webhooks come in round 3. Until then every message is left alone, whoever sent it. */
  async getWebhookActionAndData(): Promise<WebhookActionResult> {
    return { action: PaymentActions.NOT_SUPPORTED }
  }
}
