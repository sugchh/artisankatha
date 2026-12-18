import { RazorpayError, type RazorpayApi, type RazorpayRefund } from "../client"
// @ts-expect-error slice 65: the Order operations widget, the read's one caller, comes with it
import { readRecordedPayment } from "../payments"
import type { RazorpayAccount } from "../service"

// The seam is the payment data the provider writes (`authorizePayment`'s
// payment id, `refundPayment`'s refunds), read back for the Order operations
// widget (04 D.8; ADR-131) with each refund as Razorpay holds it now
// (ADR-268), through a scripted stand-in for the Razorpay API. The read
// against the fake, through Admin's route, is proved by
// integration-tests/http/shipment.spec.ts.
//
// The old file (ADR 0138). The account's type lives beside the provider here, with the key's id.
// Its one function, the read of a payment's recorded refunds, has one caller in the old store, the
// Order operations widget that comes with shipments (slice 65), so every case waits for it. The
// refunds of payments the store can't honour read Razorpay through the checkout's gateway instead
// (modules/checkout/gateway.ts).

const DATA = {
  razorpay_payment_id: "pay_1",
  refunds: [
    { refund_id: "rfnd_1", receipt: "r1", amount: 49900, status: "pending", utr_or_arn: null },
    { refund_id: "rfnd_2", receipt: "r2", amount: 9900, status: "pending", utr_or_arn: null },
  ],
}

/** The payment as recorded, every refund as Razorpay answered it when it was made. */
const RECORDED = {
  payment_id: "pay_1",
  refunds: [
    { amount_paise: 49900, status: "pending", utr_or_arn: null },
    { amount_paise: 9900, status: "pending", utr_or_arn: null },
  ],
}

/** A refund as Razorpay holds it now. */
const atRazorpay = (overrides: Partial<RazorpayRefund> = {}): RazorpayRefund => ({
  id: "rfnd_1",
  payment_id: "pay_1",
  amount: 49900,
  receipt: "r1",
  status: "processed",
  utr_or_arn: "74836215403928",
  ...overrides,
})

/** A Razorpay account whose API answers the payment's refunds as scripted, and the payments it was asked about. */
function razorpay(refunds: () => Promise<readonly RazorpayRefund[]>) {
  const reads: string[] = []
  const api = {
    async paymentRefunds(paymentId: string) {
      reads.push(paymentId)
      return refunds()
    },
  } as Partial<RazorpayApi> as RazorpayApi
  const account: RazorpayAccount = {
    api,
    keyId: "rzp_test_paymentsKey",
    keySecret: "test-only-key-secret",
    webhookSecret: "test-only-webhook-secret",
  }
  return { account, reads }
}

describe("readRecordedPayment", () => {
  it.skip("slice 65: reads each recorded refund with the status and UTR or ARN Razorpay holds now, in one read of the payment's refunds", async () => {
    const { account, reads } = razorpay(async () => [
      atRazorpay({ id: "rfnd_2", amount: 9900, receipt: "r2", status: "failed", utr_or_arn: null }),
      atRazorpay(),
      // Made in Razorpay's dashboard, never recorded: not the order's refund.
      atRazorpay({ id: "rfnd_3", amount: 5000, receipt: null }),
    ])

    expect(await readRecordedPayment(DATA, account)).toEqual({
      payment_id: "pay_1",
      refunds: [
        { amount_paise: 49900, status: "processed", utr_or_arn: "74836215403928" },
        { amount_paise: 9900, status: "failed", utr_or_arn: null },
      ],
    })
    expect(reads).toEqual(["pay_1"])
  })

  it.skip("slice 65: keeps a refund as recorded when Razorpay does not hold it, and every refund while Razorpay cannot be read or the store has no Razorpay account", async () => {
    expect(await readRecordedPayment(DATA, razorpay(async () => [atRazorpay()]).account)).toEqual({
      payment_id: "pay_1",
      refunds: [
        { amount_paise: 49900, status: "processed", utr_or_arn: "74836215403928" },
        { amount_paise: 9900, status: "pending", utr_or_arn: null },
      ],
    })
    for (const kind of ["unavailable", "refused"] as const) {
      const { account } = razorpay(async () => {
        throw new RazorpayError(kind, "Razorpay is unavailable (paymentRefunds)")
      })
      expect(await readRecordedPayment(DATA, account)).toEqual(RECORDED)
    }
    expect(await readRecordedPayment(DATA, null)).toEqual(RECORDED)
  })

  it.skip("slice 65: passes on a failure that is not Razorpay's", async () => {
    const { account } = razorpay(async () => {
      throw new TypeError("not a Razorpay failure")
    })
    await expect(readRecordedPayment(DATA, account)).rejects.toThrow("not a Razorpay failure")
  })

  it.skip("slice 65: asks Razorpay nothing for a payment without refunds, and reads data it did not write as nothing: a cash-on-delivery payment, or a malformed refund", async () => {
    const { account, reads } = razorpay(async () => [atRazorpay()])

    expect(await readRecordedPayment({ razorpay_payment_id: "pay_1" }, account)).toEqual({
      payment_id: "pay_1",
      refunds: [],
    })
    expect(await readRecordedPayment({}, account)).toEqual({ payment_id: null, refunds: [] })
    expect(await readRecordedPayment(null, account)).toEqual({ payment_id: null, refunds: [] })
    expect(
      await readRecordedPayment({ refunds: [{ amount: "499" }, { amount: 4.5 }] }, account)
    ).toEqual({ payment_id: null, refunds: [] })
    expect(reads).toEqual([])
  })
})
