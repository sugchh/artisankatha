import { RAZORPAY, paise, toRupees } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import {
  AbstractPaymentProvider,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { paiseOf } from "../../lib/money"
import {
  RAZORPAY_API,
  RazorpayError,
  WebhookDelivery,
  createRazorpayClient,
  type RazorpayApi,
  type RazorpayPayment,
} from "./client"
import { choosePayment, paymentMismatch, refundOnce, type ExpectedPayment } from "./payments"
import { isSigned, signedBody } from "./signature"

/** What medusa-config.ts gives: Razorpay's key, the webhook's secret, and the tests' fake. */
const Options = z.object({
  keyId: z.string().startsWith("rzp_test_"),
  keySecret: z.string().min(1),
  webhookSecret: z.string().min(1),
  apiBaseUrl: z.url({ protocol: /^https?$/ }).default(RAZORPAY_API),
})

/** The store's Razorpay account: the API on its key, and the two secrets that sign what Razorpay sends. */
export type RazorpayAccount = Readonly<{
  api: RazorpayApi
  keySecret: string
  webhookSecret: string
}>

// A refund as `refundPayment` records it, in paise.
const RecordedRefund = z.object({
  refund_id: z.string(),
  receipt: z.string(),
  amount: z.number().int(),
  status: z.string(),
  utr_or_arn: z.string().nullable(),
})
// What the provider keeps of a session's data, which Medusa holds as an object of any shape and
// passes back with every call. A browser can write to it: the order it names counts only once
// Razorpay ties that order to the session, and anything else it wrote is dropped here.
const Session = z.object({
  key_id: z.string().optional().catch(undefined),
  razorpay_order_id: z.string().regex(/^order_\w+$/),
  amount: z.number().int().nonnegative(),
  currency: z.literal("INR"),
  // What a browser wrote after Razorpay's window: Medusa keeps it under `client`.
  client: z.unknown().optional(),
  // What the authorisation and the refunds wrote.
  razorpay_payment_id: z.string().optional().catch(undefined),
  status: z.string().optional().catch(undefined),
  method: z.string().nullable().optional().catch(undefined),
  refunds: z.array(RecordedRefund).optional().catch(undefined),
})
type Session = z.infer<typeof Session>
/** What the payment module's session store answers, read when a delivery names a session. */
type SessionStore = {
  list(
    filters: { id: string },
    config: { select: string[] }
  ): Promise<{ provider_id: string; data?: Data | null }[]>
}
const Claim = z.object({
  razorpay_payment_id: z.string().max(40),
  razorpay_signature: z.string().max(64),
})
type Data = Record<string, unknown>

/** Razorpay as a way to pay. Medusa calls these methods, and they call Razorpay. */
export default class RazorpayProvider extends AbstractPaymentProvider {
  static identifier = "razorpay"

  private readonly account: RazorpayAccount
  private readonly sessions: () => SessionStore

  /** Stops the backend's start when a key is missing, or isn't a test key: no real money moves. */
  static validateOptions(options: Data): void {
    if (Options.safeParse(options).success) return
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Razorpay needs a test key (an id that starts with rzp_test_), its secret and the webhook's secret."
    )
  }

  /** Medusa gives the options. A test gives an account of its own instead. */
  constructor(container: Data, options: Data, account?: RazorpayAccount) {
    super(container, options)
    this.account = account ?? accountOf(Options.parse(options))
    // The container resolves a service when it is read, so the store is read at a delivery.
    this.sessions = () => container["paymentSessionService"] as SessionStore
  }

  /** Asks Razorpay for an order of the session's amount, which Medusa worked out from the cart. */
  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    // The session's id: Razorpay refuses a second order with the same receipt, and a webhook
    // delivery finds the session again by the order's notes.
    const sessionId = input.context?.idempotency_key
    if (!sessionId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A Razorpay order needs its session.")
    }
    const price = { amount: paiseOf(input.amount), currency: "INR" as const }
    const notes = { medusa_session_id: sessionId }
    const { id } = await this.account.api
      .createOrder({ ...price, receipt: sessionId, notes })
      .catch(asMedusaError)
    const data = { key_id: keyIdOf(this.config), razorpay_order_id: id, ...price }
    return { id, status: PaymentSessionStatus.PENDING, data }
  }

  /**
   * Decides whether the order is paid. Medusa asks when it turns the cart into an order, whether the
   * browser asked or Razorpay's webhook did. Razorpay's order must be this session's, and one of its
   * payments must hold the whole amount. When the browser sent Razorpay's signature, the signature
   * must be right, and that payment is the one taken.
   */
  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const session = sessionOf(input.data ?? {})
    const orderId = session.razorpay_order_id
    const claimed = this.claimedPayment(orderId, session.client)
    const { api } = this.account
    const [order, payments] = await Promise.all([
      api.order(orderId),
      api.orderPayments(orderId),
    ]).catch(asMedusaError)
    // The receipt is the session's id, from Medusa. The session's data can hold what a browser sent.
    const sessionId = input.context?.idempotency_key
    if (!sessionId || order.receipt !== sessionId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order is of another session.")
    }
    const { id: order_id, amount, currency } = order
    const candidates = payments.filter(({ id }) => !claimed || id === claimed)
    const chosen = choosePayment(candidates, { order_id, amount, currency })
    if ("mismatch" in chosen) throw unpaid(chosen.mismatch)
    // A session has no refunds before its payment, so any it holds now are a browser's.
    const { refunds: _written, ...kept } = session
    return { status: statusOf(chosen.payment), data: withPayment(kept, chosen.payment) }
  }

  /** Answers from the order's payments, as the authorisation reads them. Medusa itself never asks. */
  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const session = sessionOf(input.data ?? {})
    const expected = expectedOf(session)
    const payments = await this.account.api.orderPayments(expected.order_id).catch(asMedusaError)
    const chosen = choosePayment(payments, expected)
    if ("mismatch" in chosen) return { status: PaymentSessionStatus.PENDING, data: session }
    return { status: statusOf(chosen.payment), data: withPayment(session, chosen.payment) }
  }

  /**
   * Takes the money that Razorpay holds. Razorpay may have taken it by itself, so this reads the
   * payment first, and reads it again when Razorpay refuses the capture.
   */
  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const session = sessionOf(input.data ?? {})
    const held = await this.readPayment(session)
    if (held.status === "captured") return { data: withPayment(session, held) }
    if (held.status !== "authorized") {
      const why = `A Razorpay payment cannot be captured from the status ${held.status}`
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
    }
    try {
      const captured = await this.account.api.capture(held.id, held.amount, held.currency)
      return { data: withPayment(session, captured) }
    } catch (error) {
      const latest = await this.readPayment(session)
      if (latest.status === "captured") return { data: withPayment(session, latest) }
      return asMedusaError(error)
    }
  }

  /**
   * Gives money back. Medusa's id for the refund is the receipt, and Razorpay's refund under that
   * receipt is taken when there is one, so a refund that Medusa asks for twice is made once.
   */
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const session = sessionOf(input.data ?? {})
    const paymentId = paymentIdOf(session, "A valid Razorpay payment id is required to refund")
    const receipt = input.context?.idempotency_key
    if (!receipt) {
      const why = "A Razorpay refund is made through a refund of the order's payment in Admin"
      throw new MedusaError(MedusaError.Types.INVALID_DATA, why)
    }
    const amount = paiseOf(input.amount)
    const refund = await refundOnce(this.account.api, paymentId, {
      amount,
      receipt,
      notes: {},
    }).catch(asMedusaError)
    const { id: refund_id, status, utr_or_arn } = refund
    const added = { refund_id, receipt, amount: refund.amount, status, utr_or_arn }
    return { data: { ...session, refunds: [...(session.refunds ?? []), added] } }
  }

  /** Keeps what the browser wrote. A Razorpay order's amount never changes: a new bag, a new session. */
  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const session = sessionOf(input.data ?? {})
    if (paiseOf(input.amount) !== session.amount || input.currency_code.toUpperCase() !== "INR") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A Razorpay order keeps its amount.")
    }
    return { data: session }
  }

  // Razorpay has nothing to undo here. An unpaid order expires, and Razorpay gives back a payment
  // that nobody captures, by itself.
  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return { data: input.data ?? {} }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: input.data ?? {} }
  }

  // Answers the session's data itself, as the old store's did. Medusa never calls it.
  async retrievePayment(input: RetrievePaymentInput): Promise<Data> {
    const session = sessionOf(input.data ?? {})
    if (!session.razorpay_payment_id) return session
    return withPayment(session, await this.readPayment(session))
  }

  /**
   * Reads a webhook delivery. One that Razorpay didn't sign is refused before anything in it is
   * read. A paid order, or a payment that Razorpay holds, is told to Medusa as authorized for the
   * session in its notes: Medusa then turns that session's cart into an order, through the same
   * checks as the browser's press. Everything else is left alone.
   */
  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    const raw = signedBody(payload.rawData, payload.headers, this.account.webhookSecret)
    if (!raw) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid Razorpay webhook signature")
    }
    const delivery = WebhookDelivery.safeParse(JSON.parse(raw.toString("utf8")))
    if (!delivery.success || !PAID_EVENTS.has(delivery.data.event)) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }
    const { order, payment } = delivery.data.payload
    const sessionId =
      order?.entity.notes.medusa_session_id ?? payment?.entity.notes.medusa_session_id
    const orderId = order?.entity.id ?? payment?.entity.order_id
    const amount = payment?.entity.amount ?? order?.entity.amount_paid
    if (!sessionId || !orderId || amount === undefined) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }
    // Medusa 2.22.7's workflow reads a session it can't find as every cart's, and completes the
    // first cart it meets (ADR 0103). A payment's notes are the browser's to write. So a delivery
    // counts only for a session of this provider that still holds this Razorpay order.
    const select = ["provider_id", "data"]
    const [held] = await this.sessions().list({ id: sessionId }, { select })
    if (held?.provider_id !== RAZORPAY || held.data?.razorpay_order_id !== orderId) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }
    return {
      action: PaymentActions.AUTHORIZED,
      data: { session_id: sessionId, amount: toRupees(paise(amount)) },
    }
  }

  /** The payment the browser names, when it sent one: Razorpay must have signed it. */
  private claimedPayment(orderId: string, client: unknown): string | null {
    if (client === undefined) return null
    const claim = Claim.safeParse(client)
    if (!claim.success || !isSigned(orderId, claim.data, this.account.keySecret)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid Razorpay payment signature")
    }
    return claim.data.razorpay_payment_id
  }

  /** The payment the data names, read from Razorpay, and checked against the session's order. */
  private async readPayment(session: Session): Promise<RazorpayPayment> {
    const paymentId = paymentIdOf(session, "A valid Razorpay payment id is required")
    const payment = await this.account.api.payment(paymentId).catch(asMedusaError)
    const mismatch = paymentMismatch(payment, expectedOf(session))
    if (mismatch) throw new MedusaError(MedusaError.Types.INVALID_DATA, mismatch)
    return payment
  }
}

/** The account Medusa's options open: the API on Razorpay's own address, or on the tests' fake. */
function accountOf(options: z.infer<typeof Options>): RazorpayAccount {
  const { keyId, keySecret, webhookSecret, apiBaseUrl } = options
  const api = createRazorpayClient({ baseUrl: apiBaseUrl, keyId, keySecret, logger })
  return { api, keySecret, webhookSecret }
}

/** The key's id from the options, which the browser needs to open Razorpay's window. */
function keyIdOf(options: unknown): string | undefined {
  const keyId = z.object({ keyId: z.string() }).safeParse(options)
  return keyId.success ? keyId.data.keyId : undefined
}

/** What a session's data holds. A session that names no Razorpay order was never Razorpay's. */
function sessionOf(data: Data): Session {
  const session = Session.safeParse(data)
  if (session.success) return session.data
  const why = "The payment session names no Razorpay order"
  throw new MedusaError(MedusaError.Types.INVALID_DATA, why)
}

function expectedOf({ razorpay_order_id: order_id, amount, currency }: Session): ExpectedPayment {
  return { order_id, amount, currency }
}

/** The payment that the authorisation took, which a capture, a refund or a read needs. */
function paymentIdOf(session: Session, why: string): string {
  if (session.razorpay_payment_id) return session.razorpay_payment_id
  throw new MedusaError(MedusaError.Types.INVALID_DATA, why)
}

/** No payment pays for the order: a paid one's mismatch, or that nothing was paid yet. */
function unpaid(mismatch: string | null): MedusaError {
  if (mismatch) return new MedusaError(MedusaError.Types.INVALID_DATA, mismatch)
  const why = "The Razorpay order has not been paid"
  return new MedusaError(MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR, why)
}

/** A captured payment is told to Medusa as captured, so Medusa doesn't capture it again. */
function statusOf(payment: RazorpayPayment): PaymentSessionStatus {
  return payment.status === "captured"
    ? PaymentSessionStatus.CAPTURED
    : PaymentSessionStatus.AUTHORIZED
}

/** The session's data with the payment's id, status and method: nothing about the payer. */
function withPayment(data: Data, { id, status, method }: RazorpayPayment): Data {
  return { ...data, razorpay_payment_id: id, status, method }
}

/**
 * Razorpay's failures become Medusa's errors, in Razorpay's words. Medusa passes its own errors on
 * as they are, and would put "Payment authorization failed" in place of any other.
 */
function asMedusaError(error: unknown): never {
  if (error instanceof RazorpayError) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, error.message)
  }
  throw error
}

/** The events that say Razorpay holds the money. */
const PAID_EVENTS = new Set(["order.paid", "payment.captured", "payment.authorized"])
