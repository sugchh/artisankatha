import {
  RazorpayError,
  type RazorpayApi,
  type RazorpayPayment,
  type RazorpayRefund,
} from "../../razorpay/client"
import type { RazorpayAccount } from "../../razorpay/service"
import {
  captureGatewayPayment,
  findGatewayPayments,
  hasGatewayPayment,
  readGatewayMoney,
  readPaidAt,
  readGatewayRefund,
  readReturn,
  refundGatewayPayment,
  refundUnlessFailed,
} from "../gateway"

// The checkout module's reads of the gateway (03 §5.3 settle steps 3 and 8,
// §3.7; 04 D.4, D.5; ADR-118): the payments of an attempt's Razorpay order,
// the refund of a payment that cannot be honoured, and the reconciler's two
// reads, whether the order has any payment at all and how its refund stands. The seam is the Razorpay
// account they are given, a scripted stand-in for the API; settle's and the
// reconciler's use of them against the fake is proved by
// integration-tests/http/razorpay.spec.ts and reconcile.spec.ts.
//
// The old file (ADR 0137, ADR 0138). The account's type lives beside the provider here, with the
// key's id. Settle reads only which payments pay, so the read answers their ids.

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

  it("refunds the attempt's payment once, under its receipt, at optimum speed", async () => {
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

  it("finds the refund Razorpay already made under the receipt instead of refunding twice", async () => {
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

  it("makes a new refund under the receipt when the one Razorpay made under it failed", async () => {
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

  it("refuses a refund without the payment, the receipt or the account", async () => {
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

  it("tells whether the attempt's order has any payment at all, a failed one included", async () => {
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

  it("re-reads the attempt's refund by its id, with the UTR or ARN once the bank gave one", async () => {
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

// The store's own cases (ADR 0190): what became of the money, whoever moved it, and the payment that
// Razorpay only authorized. What Razorpay answers was read from the real one in test mode.
describe("what became of an attempt's money", () => {
  const down = async () => {
    throw new RazorpayError("unavailable", "Razorpay is unavailable")
  }
  const refused = (why: string) =>
    new RazorpayError("refused", `Razorpay refused the request: ${why}`)
  const refund = (overrides: Partial<RazorpayRefund> = {}): RazorpayRefund => ({
    id: "rfnd_01",
    payment_id: "pay_Captured01",
    amount: 149900,
    receipt: "ref_01MEDUSA",
    status: "processed",
    utr_or_arn: "10000000000000",
    ...overrides,
  })

  it("tells what pays for it from what is held for another amount and what went back whole", async () => {
    const { razorpay, calls } = account({
      orderPayments: async () => [
        payment({ id: "pay_Waiting01", status: "created" }),
        payment({ id: "pay_Failed01", status: "failed" }),
        payment({ id: "pay_Authorized01", status: "authorized" }),
        payment({ id: "pay_Captured01" }),
        payment({ id: "pay_WithFee01", amount: 153437 }),
        payment({ id: "pay_Dollars01", currency: "USD", status: "authorized" }),
        payment({ id: "pay_Returned01", status: "refunded" }),
        payment({ id: "pay_Returned02", status: "refunded" }),
        payment({ id: "pay_ReturnedFee01", status: "refunded", amount: 153437 }),
        payment({ id: "pay_Elsewhere01", order_id: "order_Another01" }),
      ],
    })
    expect(await readGatewayMoney(attempt, razorpay)).toEqual({
      paying: [
        { id: "pay_Captured01", captured: true },
        { id: "pay_Authorized01", captured: false },
      ],
      unmatched: ["pay_WithFee01", "pay_Dollars01"],
      returned: ["pay_Returned02", "pay_Returned01"],
    })
    expect(calls).toHaveLength(1)
    expect(await readGatewayMoney(attempt, account({ orderPayments: down }).razorpay)).toBe(
      "unavailable"
    )
  })

  it("reads when a payment was made, and says so when Razorpay can't be read", async () => {
    const made = async () => payment({ created_at: 1_790_000_000 })
    const { razorpay } = account({ payment: made })
    expect(await readPaidAt("pay_Captured01", razorpay)).toEqual(new Date(1_790_000_000_000))
    await expect(readPaidAt("pay_Captured01", account({ payment: down }).razorpay)).rejects.toThrow(
      RazorpayError
    )
  })

  it("captures the attempt's amount, and takes a capture that Razorpay made by itself, or whose answer was lost, as made", async () => {
    const taken = account({ capture: async () => payment() })
    await captureGatewayPayment(attempt, "pay_Captured01", taken.razorpay)
    expect(taken.calls).toEqual([{ name: "capture", args: ["pay_Captured01", 149900, "INR"] }])

    for (const failure of [
      refused("This payment has already been captured"),
      await down().catch((e) => e),
    ]) {
      const { razorpay } = account({
        capture: () => Promise.reject(failure),
        payment: async () => payment(),
      })
      await expect(
        captureGatewayPayment(attempt, "pay_Captured01", razorpay)
      ).resolves.toBeUndefined()
    }
  })

  it("throws a capture that wasn't made in Razorpay's words, though the payment can't be read again", async () => {
    const why = refused("Your account can't capture this payment")
    for (const again of [async () => payment({ status: "authorized" }), down]) {
      const { razorpay } = account({ capture: () => Promise.reject(why), payment: again })
      await expect(captureGatewayPayment(attempt, "pay_Captured01", razorpay)).rejects.toBe(why)
    }
    await expect(captureGatewayPayment(attempt, "pay_Captured01", null)).rejects.toThrow(
      /not configured/
    )
  })

  it("reads the refund that gave a payment back, the one still on its way before one that arrived", async () => {
    const readOf = (...refunds: RazorpayRefund[]) =>
      readReturn(
        attempt,
        "pay_Captured01",
        account({ paymentRefunds: async () => refunds }).razorpay
      )

    const arrived = refund({ id: "rfnd_Part01", amount: 50000 })
    const underWay = refund({
      id: "rfnd_Rest01",
      amount: 99900,
      status: "pending",
      utr_or_arn: null,
    })
    expect(await readOf(arrived, underWay)).toMatchObject({ refund_id: "rfnd_Rest01" })
    expect(await readOf(refund())).toEqual({
      refund_id: "rfnd_01",
      status: "processed",
      utr_or_arn: "10000000000000",
    })
    expect(await readOf(refund({ status: "failed" }))).toBeNull()
    expect(await readOf(arrived)).toBeNull()
    expect(
      await readReturn(attempt, "pay_Captured01", account({ paymentRefunds: down }).razorpay)
    ).toBe("unavailable")
  })

  it("never gives back what another hand gave back: Razorpay refuses it, and the refund that stands is the answer", async () => {
    const { razorpay, calls } = account({
      paymentRefunds: async () => [refund()],
      refund: () => Promise.reject(refused("The payment has been fully refunded already")),
      payment: async () => payment({ status: "refunded" }),
    })
    expect(await refundGatewayPayment(attempt, razorpay)).toMatchObject({ refund_id: "rfnd_01" })
    expect(calls.filter(({ name }) => name === "refund")).toHaveLength(1)
  })

  it("gives back what is left of a payment that another hand gave back in part", async () => {
    const { razorpay, calls } = account({
      paymentRefunds: async () => [
        refund({ id: "rfnd_ByHand01", receipt: null, amount: 50000 }),
        refund({ id: "rfnd_Failed01", status: "failed" }),
      ],
      refund: async (_payment, { amount }) => {
        if (amount > 99900)
          throw refused("The refund amount provided is greater than amount captured")
        return refund({ id: "rfnd_Rest01", amount })
      },
      payment: async () => payment(),
    })
    expect(await refundGatewayPayment(attempt, razorpay)).toMatchObject({
      refund_id: "rfnd_Rest01",
    })
    const asked = calls.flatMap(({ name, args }) => (name === "refund" ? [args[1]] : []))
    expect(asked).toMatchObject([
      { amount: 149900, receipt: "late_pa_01GATEWAY" },
      { amount: 99900, receipt: "late_pa_01GATEWAY" },
    ])
  })

  it("asks once when nobody answers, though another hand gave a part back: the refund may still be made", async () => {
    const { razorpay, calls } = account({
      paymentRefunds: async () => [refund({ receipt: null, amount: 50000 })],
      refund: down,
      payment: async () => payment(),
    })
    await expect(refundGatewayPayment(attempt, razorpay)).rejects.toMatchObject({
      kind: "unavailable",
    })
    expect(calls.filter(({ name }) => name === "refund")).toHaveLength(1)
  })

  // ADR 0200.
  it("makes no refund by itself once Razorpay took one and failed it, and answers how the money stands", async () => {
    const answerOf = async (refund_id: string | null, ...held: RazorpayRefund[]) => {
      const { razorpay, calls } = account({ paymentRefunds: async () => held })
      const answer = await refundUnlessFailed({ ...attempt, refund_id }, razorpay).catch(
        (error: RazorpayError) => error.kind
      )
      expect(calls.map(({ name }) => name)).toEqual(["paymentRefunds"])
      return answer
    }
    const own = refund({ id: "rfnd_Own01", receipt: "late_pa_01GATEWAY", status: "failed" })
    const medusas = refund({ id: "rfnd_Medusa01", status: "failed" })
    const byHand = refund({ id: "rfnd_ByHand01", receipt: null })

    const failed = { refund_id: "rfnd_Own01", status: "failed" }
    expect(await answerOf("rfnd_Own01", own)).toMatchObject(failed)
    // The answer to it was lost, so the attempt never knew it.
    expect(await answerOf(null, own)).toMatchObject(failed)
    expect(await answerOf("rfnd_Medusa01", medusas)).toMatchObject({ refund_id: "rfnd_Medusa01" })
    // The whole amount went back from the dashboard, or only a part of it did.
    const whole = { refund_id: "rfnd_ByHand01", status: "processed" }
    expect(await answerOf("rfnd_Own01", byHand, own)).toMatchObject(whole)
    expect(await answerOf("rfnd_Own01", { ...byHand, amount: 50000 }, own)).toMatchObject(failed)
    // It reads as made after all.
    const made = refund({ id: "rfnd_Medusa01" })
    expect(await answerOf("rfnd_Medusa01", made)).toMatchObject({ status: "processed" })
    // Razorpay's list hasn't got it, which says nothing.
    expect(await answerOf("rfnd_Medusa01")).toBe("unavailable")
  })

  it("captures a payment that is only authorized before it gives it back, and passes on any other refusal", async () => {
    let status: RazorpayPayment["status"] = "authorized"
    const held = account({
      paymentRefunds: async () => [],
      refund: async () => {
        if (status === "authorized") {
          throw refused("The payment status should be captured for action to be taken")
        }
        return refund({ receipt: "late_pa_01GATEWAY" })
      },
      payment: async () => payment({ status }),
      capture: async () => payment({ status: (status = "captured") }),
    })
    expect(await refundGatewayPayment(attempt, held.razorpay)).toMatchObject({
      refund_id: "rfnd_01",
    })
    const made = held.calls.map(({ name }) => name).filter((name) => name !== "paymentRefunds")
    expect(made).toEqual(["refund", "payment", "capture", "refund"])

    const low = refused(
      "Your account does not have enough balance to carry out the refund operation."
    )
    const poor = account({
      paymentRefunds: async () => [],
      refund: () => Promise.reject(low),
      payment: async () => payment(),
    })
    await expect(refundGatewayPayment(attempt, poor.razorpay)).rejects.toBe(low)
    expect(poor.calls.map(({ name }) => name)).not.toContain("capture")
  })
})
