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
  RefundStatus,
} from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { Refusal } from "../../lib/errors"
import { paiseOf } from "../../lib/money"
import { reportFailure } from "../../lib/report"
import {
  RAZORPAY_API,
  RazorpayError,
  WebhookDelivery,
  createRazorpayClient,
  type RazorpayApi,
  type RazorpayPayment,
  type RazorpayRefund,
  type RefundSpeed,
} from "./client"
import {
  REFUND_REFUSED,
  REFUND_UNRECORDED,
  RecordedRefund,
  choosePayment,
  isRefundId,
  isTheRefundOf,
  paymentMismatch,
  refundCodeOf,
  refundOnce,
  takeRefund,
  type ExpectedPayment,
} from "./payments"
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
  /** Public: the browser opens Razorpay's window with it. */
  keyId: string
  keySecret: string
  webhookSecret: string
}>

// What the provider keeps of a session's data, which Medusa holds as an object of any shape and
// passes back with every call. A browser can write to it: the order it names counts only once
// Razorpay ties that order to the session, and anything else it wrote is dropped here. The attempt is
// the start's own: a session that a browser starts, whose attempt it could name, makes no order
// (ADR 0137). The payment keeps it, and an order counts the payments of its own attempt alone
// (paidForOrder, ADR 0168).
const Session = z.object({
  attempt_id: z.string().optional().catch(undefined),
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
/** The payment module's refunds, whose row is there before the provider is asked for the refund. */
type RefundStore = {
  list(
    filters: { $or: ({ id: string[] } | { idempotency_key: string[] })[] },
    config: { select: string[] }
  ): Promise<
    { id: string; idempotency_key?: string | null; status: string; note?: string | null }[]
  >
}
/**
 * What Medusa notes on its own refund of a payment whose order it couldn't make (its
 * `compensatePaymentIfNeededStep`). Nothing else that the provider can read tells such a refund from an
 * order's, and refund-speed.spec.ts has Medusa make both.
 */
const NO_ORDER_MADE = "Refunded due to cart completion failure"
// What the start of a payment puts in a session's data, beside the session's id that Medusa adds.
const AttemptSession = z.object({
  attempt_id: z.string().min(1),
  cart_id: z.string().min(1),
  amount_paise: z.int().positive(),
  session_id: z.string().min(1),
})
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
  private readonly refunds: () => RefundStore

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
    this.account = account ?? accountOf(options)
    // The container resolves a service when it is read, so the store is read at a delivery.
    this.sessions = () => container["paymentSessionService"] as SessionStore
    this.refunds = () => container["refundService"] as RefundStore
  }

  /**
   * Asks Razorpay for one order for the payment attempt that started the session (ADR 0137): the
   * attempt's amount in paise, never the collection's, whose total may carry half a paise; the
   * attempt as its receipt; and in its notes the attempt, its cart and the session, which tie a
   * webhook delivery back to the session. A session no attempt started, through Medusa's own
   * route, gets no order, and neither does one whose amount isn't the attempt's. While Razorpay
   * can't or won't make the order, paying online isn't working, and the start holds nothing. The
   * shopper is asked to try later, and the operator hears of it, since nothing else would say that
   * nobody can pay (the old store's Issue 361).
   */
  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const attempt = AttemptSession.safeParse(input.data ?? {})
    if (!attempt.success) {
      const why = "A Razorpay order is made only by a payment attempt, for the amount it holds."
      throw new MedusaError(MedusaError.Types.INVALID_DATA, why)
    }
    const { attempt_id, cart_id, amount_paise, session_id } = attempt.data
    if (paiseOf(input.amount) !== amount_paise) {
      const why = "The payment session's amount isn't the amount its payment attempt holds."
      throw new MedusaError(MedusaError.Types.INVALID_DATA, why)
    }
    const notes = { attempt_id, cart_id, medusa_session_id: session_id }
    const order = await this.account.api
      .createOrder({ amount: amount_paise, currency: "INR", receipt: attempt_id, notes })
      .catch((error: unknown) => {
        if (!(error instanceof RazorpayError)) throw error
        reportFailure(logger, "razorpay_start_failed", { attempt_id }, error, error.kind)
        throw new Refusal("store_not_configured")
      })
    const data = { razorpay_order_id: order.id, amount: order.amount, currency: "INR" as const }
    return { id: order.id, status: PaymentSessionStatus.PENDING, data }
  }

  /**
   * Decides whether the order is paid. Medusa asks when it turns the cart into an order, whether the
   * browser asked or Razorpay's webhook did. Razorpay's order must be this session's, and one of its
   * payments must hold the whole amount. A payment that the browser named is the one taken when
   * Razorpay signed it. Details that Razorpay didn't sign count for nothing (ADR 0210).
   */
  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const session = sessionOf(input.data ?? {})
    const orderId = session.razorpay_order_id
    const signed = this.signedPayment(orderId, session.client)
    const { api } = this.account
    const [order, payments] = await Promise.all([
      api.order(orderId),
      api.orderPayments(orderId),
    ]).catch(asMedusaError)
    // The order's notes name the session it was made for, and Medusa gives the session's id. The
    // session's data can hold what a browser sent.
    const sessionId = input.context?.idempotency_key
    if (!sessionId || order.notes.medusa_session_id !== sessionId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order is of another session.")
    }
    const { id: order_id, amount, currency } = order
    const candidates = payments.filter(({ id }) => !signed || id === signed)
    const chosen = choosePayment(candidates, { order_id, amount, currency })
    if ("mismatch" in chosen) throw unpaid(chosen.mismatch)
    // A session has no refunds before its payment, so any it holds now are a browser's, as its `client`
    // is. The payment keeps neither.
    const { refunds: _refunds, client: _client, ...kept } = session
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
   * Gives money back. Medusa's id for the refund, or the key it was asked for with, is the receipt,
   * and Razorpay's refund under that receipt is taken when there is one, so a refund that Medusa asks
   * for twice is made once. A key can also be the id of a refund that Razorpay made for its own
   * dashboard, which has no receipt: that one is taken, and nothing is sent.
   *
   * No money goes while Razorpay holds a refund of the payment that the store has no row of, whoever
   * asks (ADR 0191): it can be the one that is asked for now, whose answer was lost. An answer that
   * doesn't come is told apart from a refusal by its code (`REFUND_UNANSWERED`).
   *
   * An order's refund goes at normal speed, and a payment that made no order at optimum speed (ADR 0199).
   */
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const session = sessionOf(input.data ?? {})
    const paymentId = paymentIdOf(session, "A valid Razorpay payment id is required to refund")
    const receipt = input.context?.idempotency_key
    if (!receipt) {
      const why = "A Razorpay refund is made through a refund of the order's payment in Admin"
      throw new MedusaError(MedusaError.Types.INVALID_DATA, why)
    }
    const { api } = this.account
    const recorded = session.refunds ?? []
    // Razorpay took it, and has failed it since. Whoever asks writes that down: only the operator's press
    // sends it again, and that one doesn't come through here (ADR 0199).
    if (recorded.some((one) => one.receipt === receipt && one.status === "failed")) {
      return { data: session }
    }
    const speed = await this.speedOf(receipt)
    const asked = { amount: paiseOf(input.amount), receipt, speed, notes: {} }
    const refund = await (
      isRefundId(receipt)
        ? takeRefund(api, paymentId, receipt)
        : refundOnce(api, paymentId, asked, (held) => this.refuseUnrecorded(held, recorded))
    ).catch(asRefundError)
    const { id: refund_id, status, utr_or_arn, created_at } = refund
    if (status === "failed") {
      const why = "Razorpay refused the request (refund): it took the refund and failed it at once"
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, why, REFUND_REFUSED)
    }
    // One from the dashboard can be for more than is asked for here: a part of it is in place of a
    // refund that failed (`standingOf`, lib/refund-work.ts).
    const added = { refund_id, receipt, amount: asked.amount, status, utr_or_arn, created_at }
    const others = recorded.filter((one) => one.refund_id !== refund_id)
    return { data: { ...session, refunds: [...others, added] } }
  }

  /** The refunds that go by one of these keys: by their own id, or by what they were asked for with. */
  private refundsUnder(keys: string[]) {
    return this.refunds().list(
      { $or: [{ id: keys }, { idempotency_key: keys }] },
      { select: ["id", "idempotency_key", "status", "note"] }
    )
  }

  /** The speed to ask for a refund at, by the note that its row was written with. */
  private async speedOf(receipt: string): Promise<RefundSpeed> {
    const rows = await this.refundsUnder([receipt])
    return rows.some(({ note }) => note === NO_ORDER_MADE) ? "optimum" : "normal"
  }

  /**
   * Stops a refund while Razorpay holds another that no row of the store's asked for or took. One that
   * the dashboard made in place of a failed refund has the failed one's receipt in the payment's data.
   */
  private async refuseUnrecorded(
    held: readonly RazorpayRefund[],
    recorded: readonly RecordedRefund[]
  ): Promise<void> {
    const standing = held.filter(({ status }) => status !== "failed")
    if (standing.length === 0) return
    // A receipt with a number is a later try of the refund it is named by (refundOnce).
    const takenAs = (one: RazorpayRefund) =>
      recorded.filter(({ refund_id }) => refund_id === one.id).map(({ receipt }) => receipt)
    const receipts = standing.flatMap((one) => [
      ...takenAs(one),
      ...(one.receipt ? [one.receipt, one.receipt.replace(/_\d+$/, "")] : [one.id]),
    ])
    const rows = await this.refundsUnder(receipts)
    const known = rows.filter(({ status }) => status !== RefundStatus.FAILED)
    const unknown = standing.filter(
      (one) =>
        !known.some(({ id, idempotency_key }) => {
          const key = idempotency_key ?? id
          return isTheRefundOf(key, one) || takenAs(one).includes(key)
        })
    )
    if (unknown.length === 0) return
    const why = `Razorpay holds a refund of this payment that the store hasn't recorded (${unknown.map(({ id }) => id).join(", ")}), so no other was sent`
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why, REFUND_UNRECORDED)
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
   * checks as the browser's press, the payment attempt's among them (ADR 0137). Medusa moves no
   * money before those checks pass. Everything else is left alone.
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

  /** The payment that the browser names, when Razorpay signed it for this order, or null. */
  private signedPayment(orderId: string, client: unknown): string | null {
    const claim = Claim.safeParse(client)
    if (!claim.success || !isSigned(orderId, claim.data, this.account.keySecret)) return null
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

/**
 * The account a set of the provider's options opens: the API on Razorpay's own address, or on the
 * tests' fake. Medusa gives the provider its options, and the checkout's own read of an attempt's
 * payments opens the same account from the same settings (account.ts).
 */
export function accountOf(options: unknown): RazorpayAccount {
  const { keyId, keySecret, webhookSecret, apiBaseUrl } = Options.parse(options)
  const api = createRazorpayClient({ baseUrl: apiBaseUrl, keyId, keySecret, logger })
  return { api, keyId, keySecret, webhookSecret }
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

/** A refund's failure in Razorpay's words, with a code that says whether the money can have gone. */
function asRefundError(error: unknown): never {
  if (!(error instanceof RazorpayError)) throw error
  const code = refundCodeOf(error)
  throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, error.message, code)
}

/** The events that say Razorpay holds the money. */
export const PAID_EVENTS = new Set(["order.paid", "payment.captured", "payment.authorized"])
