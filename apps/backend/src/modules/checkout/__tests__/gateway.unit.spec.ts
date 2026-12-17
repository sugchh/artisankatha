import { RazorpayError, type RazorpayApi, type RazorpayPayment } from "../../razorpay/client"
import type { RazorpayAccount } from "../../razorpay/service"
import {
  findGatewayPayments,
  // @ts-expect-error slice 62: the reconciler's reads of Razorpay come with it
  hasGatewayPayment,
  // @ts-expect-error slice 62: the reconciler's reads of Razorpay come with it
  readGatewayRefund,
  // @ts-expect-error slice 62: the refund of a payment the store can't honour comes with it
  refundGatewayPayment,
} from "../gateway"

// The checkout module's reads of the gateway (03 §5.3 settle steps 3 and 8,
// §3.7; 04 D.4, D.5; ADR-118): the payments of an attempt's Razorpay order,
// the refund of a payment that cannot be honoured, and the reconciler's two
// reads, whether the order has any payment at all and how its refund stands. The seam is the Razorpay
// account they are given, a scripted stand-in for the API; settle's and the
// reconciler's use of them against the fake is proved by
// integration-tests/http/razorpay.spec.ts and reconcile.spec.ts.
//
// The old file, with the payment reads that settle uses (ADR 0137). The account's type lives
// beside the provider here, with the key's id. Settle reads only which payments pay, so the read
// answers their ids. The refund and the reconciler's two reads wait for slice 62.

const ORDER_ID = "order_Gateway01"

const attempt = {
  id: "pa_01GATEWAY",
  razorpay_order_id: ORDER_ID,
  razorpay_payment_id: "pay_Captured01",
  amount_paise: 149900,
  currency: "inr",
  refund_receipt: "late_pa_01GATEWAY",
}

const payment = (overrides: Partial<RazorpayPayment> = {}): RazorpayPayment => ({
  id: "pay_Captured01",
  order_id: ORDER_ID,
  amount: 149900,
  currency: "INR",
  status: "captured",
  method: "upi",
  created_at: 1_790_000_060,
  notes: {},
  ...overrides,
})

function account(api: Partial<RazorpayApi>) {
  const calls: { name: string; args: unknown[] }[] = []
  const wrap = new Proxy(api, {
    get(target, name: string) {
      const method = target[name as keyof RazorpayApi] as
        ((...args: unknown[]) => Promise<unknown>) | undefined
      return async (...args: unknown[]) => {
        calls.push({ name, args })
        if (!method) throw new Error(`unscripted Razorpay call ${name}`)
        return method(...args)
      }
    },
  }) as RazorpayApi
  const razorpay: RazorpayAccount = {
    api: wrap,
    keyId: "rzp_test_gatewayKey",
    keySecret: "test-only-key-secret",
    webhookSecret: "test-only-webhook-secret",
  }
  return { razorpay, calls }
}

describe("the gateway reads", () => {
  it("lists the attempt's paid payments of its amount and currency, in the order they were made", async () => {
    const { razorpay } = account({
      orderPayments: async () => [
        payment({ id: "pay_Failed01", status: "failed", created_at: 1_790_000_000 }),
        payment({ id: "pay_Captured01", created_at: 1_790_000_060 }),
        payment({ id: "pay_Short01", amount: 100, created_at: 1_790_000_090 }),
        payment({ id: "pay_Captured02", created_at: 1_790_000_120 }),
      ],
    })
    expect(await findGatewayPayments(attempt, razorpay)).toEqual([
      "pay_Captured01",
      "pay_Captured02",
    ])
  })

  it("puts a captured payment before an earlier authorized one, as the provider's authorisation takes it", async () => {
    const { razorpay } = account({
      orderPayments: async () => [
        payment({ id: "pay_Authorized01", status: "authorized", created_at: 1_790_000_000 }),
        payment({ id: "pay_Captured01", created_at: 1_790_000_060 }),
      ],
    })
    expect(await findGatewayPayments(attempt, razorpay)).toEqual([
      "pay_Captured01",
      "pay_Authorized01",
    ])
  })

  it("answers unavailable while Razorpay cannot be read or is not configured, and nothing for an attempt without an order", async () => {
    const { razorpay } = account({
      orderPayments: async () => {
        throw new RazorpayError("unavailable", "Razorpay is unavailable (orderPayments)")
      },
    })
    expect(await findGatewayPayments(attempt, razorpay)).toBe("unavailable")
    expect(await findGatewayPayments(attempt, null)).toBe("unavailable")
    expect(await findGatewayPayments({ ...attempt, razorpay_order_id: null }, razorpay)).toEqual([])
  })

  it.skip("slice 62: refunds the attempt's payment once, under its receipt, at optimum speed", async () => {
    const { razorpay, calls } = account({
      paymentRefunds: async () => [],
      refund: async () => ({
        id: "rfnd_Late01",
        payment_id: "pay_Captured01",
        amount: 149900,
        receipt: "late_pa_01GATEWAY",
        status: "pending",
        utr_or_arn: null,
      }),
    })
    expect(await refundGatewayPayment(attempt, razorpay)).toEqual({
      refund_id: "rfnd_Late01",
      status: "pending",
      utr_or_arn: null,
    })
    expect(calls).toEqual([
      { name: "paymentRefunds", args: ["pay_Captured01"] },
      {
        name: "refund",
        args: [
          "pay_Captured01",
          {
            amount: 149900,
            receipt: "late_pa_01GATEWAY",
            speed: "optimum",
            notes: { attempt_id: "pa_01GATEWAY" },
          },
        ],
      },
    ])
  })

  it.skip("slice 62: finds the refund Razorpay already made under the receipt instead of refunding twice", async () => {
    const { razorpay, calls } = account({
      paymentRefunds: async () => [
        {
          id: "rfnd_Late01",
          payment_id: "pay_Captured01",
          amount: 149900,
          receipt: "late_pa_01GATEWAY",
          status: "processed",
          utr_or_arn: "512345678901",
        },
      ],
    })
    expect(await refundGatewayPayment(attempt, razorpay)).toEqual({
      refund_id: "rfnd_Late01",
      status: "processed",
      utr_or_arn: "512345678901",
    })
    expect(calls.map((call) => call.name)).toEqual(["paymentRefunds"])
  })

  it.skip("slice 62: makes a new refund under the receipt when the one Razorpay made under it failed", async () => {
    const failed = {
      id: "rfnd_Failed01",
      payment_id: "pay_Captured01",
      amount: 149900,
      receipt: "late_pa_01GATEWAY",
      status: "failed" as const,
      utr_or_arn: null,
    }
    const { razorpay, calls } = account({
      paymentRefunds: async () => [failed],
      refund: async () => ({ ...failed, id: "rfnd_Again01", status: "pending" }),
    })
    expect(await refundGatewayPayment(attempt, razorpay)).toEqual({
      refund_id: "rfnd_Again01",
      status: "pending",
      utr_or_arn: null,
    })
    expect(calls.map((call) => call.name)).toEqual(["paymentRefunds", "refund"])
  })

  it.skip("slice 62: refuses a refund without the payment, the receipt or the account", async () => {
    const { razorpay, calls } = account({})
    await expect(
      refundGatewayPayment({ ...attempt, razorpay_payment_id: null }, razorpay)
    ).rejects.toThrow(/payment/)
    await expect(
      refundGatewayPayment({ ...attempt, refund_receipt: null }, razorpay)
    ).rejects.toThrow(/receipt/)
    await expect(refundGatewayPayment(attempt, null)).rejects.toThrow(/not configured/)
    expect(calls).toEqual([])
  })

  it.skip("slice 62: tells whether the attempt's order has any payment at all, a failed one included", async () => {
    const some = account({ orderPayments: async () => [payment({ status: "failed" })] })
    expect(await hasGatewayPayment(attempt, some.razorpay)).toBe(true)
    const none = account({ orderPayments: async () => [] })
    expect(await hasGatewayPayment(attempt, none.razorpay)).toBe(false)
    // Cash on delivery has no Razorpay order: no payment ever reaches one.
    expect(await hasGatewayPayment({ ...attempt, razorpay_order_id: null }, none.razorpay)).toBe(
      false
    )
    const down = account({
      orderPayments: async () => {
        throw new RazorpayError("unavailable", "Razorpay is unavailable (orderPayments)")
      },
    })
    expect(await hasGatewayPayment(attempt, down.razorpay)).toBe("unavailable")
    expect(await hasGatewayPayment(attempt, null)).toBe("unavailable")
  })

  it.skip("slice 62: re-reads the attempt's refund by its id, with the UTR or ARN once the bank gave one", async () => {
    const refund = {
      id: "rfnd_Late01",
      payment_id: "pay_Captured01",
      amount: 149900,
      receipt: "late_pa_01GATEWAY",
      status: "processed" as const,
      utr_or_arn: "77771790000000",
    }
    const { razorpay, calls } = account({
      paymentRefunds: async () => [{ ...refund, id: "rfnd_Other01", receipt: null }, refund],
    })
    const pending = { ...attempt, refund_id: "rfnd_Late01" }
    expect(await readGatewayRefund(pending, razorpay)).toEqual({
      refund_id: "rfnd_Late01",
      status: "processed",
      utr_or_arn: "77771790000000",
    })
    expect(calls).toEqual([{ name: "paymentRefunds", args: ["pay_Captured01"] }])
    expect(await readGatewayRefund({ ...pending, refund_id: "rfnd_Gone01" }, razorpay)).toBeNull()
    const down = account({
      paymentRefunds: async () => {
        throw new RazorpayError("unavailable", "Razorpay is unavailable (paymentRefunds)")
      },
    })
    expect(await readGatewayRefund(pending, down.razorpay)).toBe("unavailable")
    expect(await readGatewayRefund(pending, null)).toBe("unavailable")
  })
})
