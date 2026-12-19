import { randomUUID } from "node:crypto"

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
  RetrievePaymentOutput,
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

// Cash on delivery, as a payment provider of the store's own (ADR 0100), so an order's payment
// names the way it was paid. It moves no money. An order is authorised when it is placed. The
// courier collects the cash, and the operator captures the payment in Admin when it comes. A
// refund is the operator's own UPI transfer, made outside the store: the refund records its
// reference, the UTR, and nothing else. There is no webhook.

/** A UPI transfer's reference: 12 to 22 letters and digits. */
export const UTR = /^[A-Za-z0-9]{12,22}$/

/** The one record the provider reads: a refund's note, through the payment module's refund service. */
type RefundReader = {
  retrieve(id: string, config: { select: string[] }): Promise<{ note?: string | null }>
}

/** What a refund of a cash payment records: the operator paid by UPI, with this UTR. */
type ManualUpiRefund = { method: "manual_upi"; utr: string }

export default class CodPaymentProviderService extends AbstractPaymentProvider {
  static identifier = "cod"

  /** The payment module's refund service, read when a refund is recorded. */
  protected readonly refunds_: () => RefundReader

  constructor(cradle: Record<string, unknown>, options?: Record<string, unknown>) {
    super(cradle, options)
    // The cradle resolves a registration when it is read, so the service is read at the refund.
    this.refunds_ = () => cradle["refundService"] as RefundReader
  }

  async initiatePayment(_input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    return { id: randomUUID(), data: {} }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    return { status: PaymentSessionStatus.AUTHORIZED, data: input.data ?? {} }
  }

  // A cash payment stays authorised until the operator captures it.
  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    return { status: PaymentSessionStatus.AUTHORIZED, data: input.data ?? {} }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    return { data: input.data ?? {} }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return { data: input.data ?? {} }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: input.data ?? {} }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    return { data: input.data ?? {} }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return input.data ?? {}
  }

  // The operator has paid the customer by UPI, and records the refund in Admin with the transfer's
  // UTR, and nothing else, as its note. Medusa stores the refund with its note before it calls the
  // provider, and passes the refund's id as the idempotency key, not the note. So the note is read
  // back here, and a note that isn't a UTR refuses the refund. Medusa 2.22.7 then marks the refund
  // failed and soft-deletes it, so the refused note stays in its row: a check before Medusa writes
  // it is an Issue.
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const refundId = input.context?.idempotency_key
    if (!refundId) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "A cash-on-delivery refund is recorded through a refund of the order's payment in Admin"
      )
    }
    const { note } = await this.refunds_().retrieve(refundId, { select: ["note"] })
    const utr = note?.trim() ?? ""
    if (!UTR.test(utr)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Pay the customer by UPI first, then write only the transfer's UTR (12 to 22 letters and digits) as the refund's note: no UPI id, account or other detail"
      )
    }
    const refund: ManualUpiRefund = { method: "manual_upi", utr }
    return { data: { ...input.data, ...refund } }
  }

  async getWebhookActionAndData(
    _payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    return { action: PaymentActions.NOT_SUPPORTED }
  }
}
