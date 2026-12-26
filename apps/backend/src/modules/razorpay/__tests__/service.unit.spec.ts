import { createHmac } from "node:crypto"

import { ERROR_CODES, RAZORPAY } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import { MedusaError, PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"
import * as Sentry from "@sentry/node"

import {
  RazorpayError,
  type RazorpayApi,
  type RazorpayOrder,
  type RazorpayPayment,
  type RazorpayRefund,
} from "../client"
import RazorpayPaymentProviderService from "../service"

// The Razorpay provider (04 D.2 `razorpay` row, F.1; 03 §3.8.1), ported from
// the old store's service and its tests: the payment module calls it at
// Medusa's payment seam, and it reaches Razorpay only through the client it
// is given. The seam of these tests is that client, a scripted stand-in for
// the API that records every call; the HTTP path to the fake is proved by
// integration-tests/http/razorpay.spec.ts.
//
// The old file, with what pins the old store's implementation changed (ADR 0103). A session holds
// what `initiatePayment` writes. Lesson 19's rule stays in the payment attempt's form (ADR 0137):
// Razorpay's order counts only when its notes name the session, whose id Medusa gives as the
// context, so every authorisation reads the order too; the receipt is the attempt's. Medusa 2.22.7
// keeps what a browser sends under the session's `client`. A refund's notes name no attempt. A
// delivery counts only for a session that the payment module holds with its Razorpay order, so
// `provider()` gives the provider a store of sessions. Two cases are the store's own: an order of
// another session, and a delivery for a session that no longer holds its order.

const KEY_SECRET = "test-only-razorpay-key-secret"
const WEBHOOK_SECRET = "test-only-razorpay-webhook-secret"
const ORDER_ID = "order_TestCheckout01"
const PAYMENT_ID = "pay_TestCheckout01"
const ATTEMPT_ID = "pa_01TESTATTEMPT"
const SESSION_ID = "payses_01TESTSESSION"
const CART_ID = "cart_01TESTCART"
// What Medusa gives the provider when it authorises: the session's id.
const CONTEXT = { idempotency_key: SESSION_ID }

type Calls = { name: string; args: unknown[] }[]

// A stand-in for the API: each method answers what the test scripts, and
// any method a test did not script refuses, so an unexpected call fails it.
function scripted(api: Partial<RazorpayApi>) {
  const calls: Calls = []
  const refuse = (name: string) => async () => {
    throw new Error(`unscripted Razorpay call ${name}`)
  }
  const record =
    <A extends unknown[], R>(name: string, method?: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      calls.push({ name, args })
      return (method ?? (refuse(name) as unknown as (...args: A) => Promise<R>))(...args)
    }
  const client: RazorpayApi = {
    createOrder: record("createOrder", api.createOrder),
    order: record("order", api.order),
    orderPayments: record("orderPayments", api.orderPayments),
    payment: record("payment", api.payment),
    capture: record("capture", api.capture),
    refund: record("refund", api.refund),
    paymentRefunds: record("paymentRefunds", api.paymentRefunds),
    paymentsMade: record("paymentsMade", api.paymentsMade),
    refundsMade: record("refundsMade", api.refundsMade),
  }
  return { client, calls }
}

// The payment module's sessions: the one the order's notes name, which holds the order.
type StoredSession = { id: string; provider_id: string; data: Record<string, unknown> }
const HELD = { id: SESSION_ID, provider_id: RAZORPAY, data: { razorpay_order_id: ORDER_ID } }

// The payment module's refunds: Medusa writes the row, with its note, before it asks the provider.
type StoredRefund = { id: string; note: string | null }

function provider(
  api: Partial<RazorpayApi> = {},
  sessions: StoredSession[] = [HELD],
  refunds: StoredRefund[] = []
) {
  const { client, calls } = scripted(api)
  const paymentSessionService = {
    list: async ({ id }: { id: string }) => sessions.filter((session) => session.id === id),
  }
  const refundService = {
    list: async ({ $or: [{ id: ids }] }: { $or: [{ id: string[] }, object] }) =>
      refunds.filter(({ id }) => ids.includes(id)),
  }
  const razorpay = new RazorpayPaymentProviderService(
    { paymentSessionService, refundService },
    {},
    { api: client, keyId: "rzp_test_unitKey", keySecret: KEY_SECRET, webhookSecret: WEBHOOK_SECRET }
  )
  return { razorpay, calls }
}

const order = (overrides: Partial<RazorpayOrder> = {}): RazorpayOrder => ({
  id: ORDER_ID,
  amount: 290000,
  currency: "INR",
  receipt: ATTEMPT_ID,
  status: "created",
  notes: {},
  ...overrides,
})

const payment = (overrides: Partial<RazorpayPayment> = {}): RazorpayPayment => ({
  id: PAYMENT_ID,
  order_id: ORDER_ID,
  amount: 290000,
  currency: "INR",
  status: "captured",
  method: "upi",
  created_at: 1_790_000_000,
  notes: {},
  ...overrides,
})

// The session's data as Medusa hands it back: what `initiatePayment` returned.
const sessionData = (overrides: Record<string, unknown> = {}) => ({
  key_id: "rzp_test_unitKey",
  razorpay_order_id: ORDER_ID,
  amount: 290000,
  currency: "INR",
  ...overrides,
})

const paymentSignature = (orderId = ORDER_ID, paymentId = PAYMENT_ID, secret = KEY_SECRET) =>
  createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex")

async function refusal(promise: Promise<unknown>): Promise<MedusaError> {
  const error = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown
  )
  expect(error).toBeInstanceOf(MedusaError)
  return error as MedusaError
}

describe("the razorpay payment provider", () => {
  it("is pp_razorpay_razorpay, the provider the India region offers for online payment", () => {
    expect(RazorpayPaymentProviderService.identifier).toBe("razorpay")
    expect(RAZORPAY).toBe("pp_razorpay_razorpay")
  })

  describe("creating the Razorpay order", () => {
    const initiate = (
      razorpay: RazorpayPaymentProviderService,
      data: Record<string, unknown>,
      amount: number | string = 2900
    ) => razorpay.initiatePayment({ amount, currency_code: "inr", data })

    it("creates one order per attempt for the attempt's amount, with the attempt as its receipt", async () => {
      const { razorpay, calls } = provider({ createOrder: async () => order() })
      const session = await initiate(razorpay, {
        attempt_id: ATTEMPT_ID,
        cart_id: CART_ID,
        amount_paise: 290000,
        session_id: SESSION_ID,
      })

      expect(calls).toEqual([
        {
          name: "createOrder",
          args: [
            {
              amount: 290000,
              currency: "INR",
              receipt: ATTEMPT_ID,
              notes: {
                attempt_id: ATTEMPT_ID,
                cart_id: CART_ID,
                medusa_session_id: SESSION_ID,
              },
            },
          ],
        },
      ])
      expect(session).toEqual({
        id: ORDER_ID,
        status: PaymentSessionStatus.PENDING,
        data: { razorpay_order_id: ORDER_ID, amount: 290000, currency: "INR" },
      })
    })

    it("takes the amount from the attempt, never the collection, whose total may carry half a paise", async () => {
      // A 12.5% promotion on ₹1,499 leaves ₹1,311.625 in Medusa's totals
      // (ADR-13); the attempt holds the paise toPaise made of it.
      const { razorpay, calls } = provider({ createOrder: async () => order({ amount: 131163 }) })
      await initiate(
        razorpay,
        { attempt_id: ATTEMPT_ID, cart_id: CART_ID, amount_paise: 131163, session_id: SESSION_ID },
        "1311.625"
      )
      expect(calls[0]?.args[0]).toMatchObject({ amount: 131163 })
    })

    it("creates no order for a session that no attempt started, or whose amount is not the attempt's", async () => {
      const { razorpay, calls } = provider()
      const withoutAttempt = await refusal(initiate(razorpay, { session_id: SESSION_ID }))
      expect(withoutAttempt.type).toBe(MedusaError.Types.INVALID_DATA)
      expect(withoutAttempt.message).toMatch(/payment attempt/)

      const notPaise = await refusal(
        initiate(razorpay, { attempt_id: ATTEMPT_ID, amount_paise: 2900.5, session_id: SESSION_ID })
      )
      expect(notPaise.type).toBe(MedusaError.Types.INVALID_DATA)

      // A session whose amount is not what the attempt holds: someone else's
      // amount in the data, never a second source of the order's amount.
      const mismatch = await refusal(
        initiate(
          razorpay,
          { attempt_id: ATTEMPT_ID, cart_id: CART_ID, amount_paise: 100, session_id: SESSION_ID },
          2900
        )
      )
      expect(mismatch.type).toBe(MedusaError.Types.INVALID_DATA)
      expect(mismatch.message).toMatch(/amount/)
      expect(calls).toEqual([])
    })

    it("answers store_not_configured, the retry message, while Razorpay cannot or will not create the order", async () => {
      const attemptData = {
        attempt_id: ATTEMPT_ID,
        cart_id: CART_ID,
        amount_paise: 290000,
        session_id: SESSION_ID,
      }
      for (const failure of [
        new RazorpayError("unavailable", "Razorpay is unavailable (createOrder)"),
        new RazorpayError("refused", "Razorpay refused the request (createOrder): 401"),
      ]) {
        const { razorpay } = provider({
          createOrder: async () => {
            throw failure
          },
        })
        const refused = await refusal(initiate(razorpay, attemptData))
        expect(refused.code).toBe("store_not_configured")
      }
      expect(ERROR_CODES.store_not_configured.message).toMatch(/try again/)

      // A fault of the store's own is not dressed up as Razorpay's.
      const { razorpay } = provider({
        createOrder: async () => {
          throw new TypeError("Cannot read properties of undefined")
        },
      })
      await expect(initiate(razorpay, attemptData)).rejects.toThrow(TypeError)
    })

    // The store's own (the old store's Issue 361, ADR 0150): the shopper's answer is the same, and
    // nothing else would tell the operator that nobody can pay online.
    it("reports a refused start to the operator once, with the attempt's id, and the store's own fault never", async () => {
      const events: Sentry.ErrorEvent[] = []
      Sentry.initWithoutDefaultIntegrations({
        dsn: "https://public@sentry.invalid/1",
        transport: (options) => Sentry.createTransport(options, async () => ({})),
        beforeSend: (event) => (events.push(event), null),
      })
      const logged = jest.spyOn(logger, "error").mockImplementation(() => {})
      const start = (thrown: Error) =>
        initiate(provider({ createOrder: () => Promise.reject(thrown) }).razorpay, {
          attempt_id: ATTEMPT_ID,
          cart_id: CART_ID,
          amount_paise: 290000,
          session_id: SESSION_ID,
        }).catch(() => undefined)
      try {
        await start(new RazorpayError("unavailable", "Razorpay is unavailable (createOrder)"))
        await start(new RazorpayError("refused", "Razorpay refused the request (createOrder): 401"))
        await start(new TypeError("Cannot read properties of undefined"))
        await Sentry.flush(2_000)
        expect(logged.mock.calls.map(([line]) => line)).toEqual([
          `razorpay_start_failed attempt_id=${ATTEMPT_ID} cause=unavailable`,
          `razorpay_start_failed attempt_id=${ATTEMPT_ID} cause=refused`,
        ])
      } finally {
        logged.mockRestore()
        await Sentry.close()
      }
      expect(events.map(({ tags, exception }) => [tags, exception?.values?.[0]?.value])).toEqual([
        [
          { label: "razorpay_start_failed", attempt_id: ATTEMPT_ID },
          "Razorpay is unavailable (createOrder)",
        ],
        [
          { label: "razorpay_start_failed", attempt_id: ATTEMPT_ID },
          "Razorpay refused the request (createOrder): 401",
        ],
      ])
    })
  })

  describe("authorising the session from the order's payments", () => {
    // Razorpay's order of this session: its notes name the session.
    const ours = async () => order({ notes: { medusa_session_id: SESSION_ID } })
    const paidWith = (...payments: RazorpayPayment[]) =>
      provider({ order: ours, orderPayments: async () => payments })

    it("works without a browser signature: it reads the order's payments and records a captured one as captured", async () => {
      const { razorpay, calls } = paidWith(payment())
      const result = await razorpay.authorizePayment({ data: sessionData(), context: CONTEXT })

      expect(calls).toEqual([
        { name: "order", args: [ORDER_ID] },
        { name: "orderPayments", args: [ORDER_ID] },
      ])
      expect(result.status).toBe(PaymentSessionStatus.CAPTURED)
      expect(result.data).toEqual({
        ...sessionData(),
        razorpay_payment_id: PAYMENT_ID,
        status: "captured",
        method: "upi",
      })
    })

    it("keeps a genuinely authorized payment authorized", async () => {
      const { razorpay } = paidWith(payment({ status: "authorized" }))
      const result = await razorpay.authorizePayment({ data: sessionData(), context: CONTEXT })
      expect(result.status).toBe(PaymentSessionStatus.AUTHORIZED)
      expect(result.data).toMatchObject({ razorpay_payment_id: PAYMENT_ID, status: "authorized" })
    })

    it("takes the first captured payment after a failed one, as a UPI retry leaves them", async () => {
      const { razorpay } = paidWith(
        payment({ id: "pay_Failed01", status: "failed", created_at: 1_790_000_000 }),
        payment({ id: "pay_Captured01", created_at: 1_790_000_060 }),
        payment({ id: "pay_Captured02", created_at: 1_790_000_120 })
      )
      const result = await razorpay.authorizePayment({ data: sessionData(), context: CONTEXT })
      expect(result.data).toMatchObject({ razorpay_payment_id: "pay_Captured01" })
    })

    it("rejects a payment of another Razorpay order", async () => {
      const { razorpay } = paidWith(payment({ order_id: "order_Other01" }))
      const refused = await refusal(
        razorpay.authorizePayment({ data: sessionData(), context: CONTEXT })
      )
      expect(refused.type).toBe(MedusaError.Types.INVALID_DATA)
      expect(refused.message).toMatch(/does not belong to this order/)
    })

    it("rejects an amount or a currency that is not the order's", async () => {
      const amount = paidWith(payment({ amount: 1 }))
      expect(
        (await refusal(amount.razorpay.authorizePayment({ data: sessionData(), context: CONTEXT })))
          .message
      ).toMatch(/amount does not match/)

      const currency = paidWith(payment({ currency: "USD" }))
      expect(
        (
          await refusal(
            currency.razorpay.authorizePayment({ data: sessionData(), context: CONTEXT })
          )
        ).message
      ).toMatch(/currency does not match/)
    })

    it("cannot complete a cart with a failed payment, or with no payment yet", async () => {
      for (const payments of [[payment({ status: "failed" })], []]) {
        const { razorpay } = paidWith(...payments)
        const refused = await refusal(
          razorpay.authorizePayment({ data: sessionData(), context: CONTEXT })
        )
        expect(refused.type).toBe(MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR)
        expect(refused.message).toMatch(/not been paid/)
      }
    })

    it("takes the payment that the browser names when Razorpay signed it, and goes by its own read beside details that nobody signed", async () => {
      const { razorpay } = paidWith(
        payment({ id: "pay_First01", created_at: 1_790_000_000 }),
        payment({ id: "pay_Browser01", created_at: 1_790_000_060 })
      )
      const authorizedWith = (client: unknown) =>
        razorpay.authorizePayment({ data: sessionData({ client }), context: CONTEXT })
      const signed = await authorizedWith({
        razorpay_payment_id: "pay_Browser01",
        razorpay_signature: paymentSignature(ORDER_ID, "pay_Browser01"),
      })
      expect(signed.data).toMatchObject({ razorpay_payment_id: "pay_Browser01" })

      for (const unsigned of [
        { razorpay_payment_id: "pay_Browser01", razorpay_signature: "0".repeat(64) },
        {
          razorpay_payment_id: "pay_Browser01",
          razorpay_signature: paymentSignature(ORDER_ID, "pay_Browser01", "another-secret"),
        },
        { razorpay_payment_id: "pay_Browser01", razorpay_signature: "short" },
        { razorpay_payment_id: "pay_Browser01" },
        "pay_Browser01",
        null,
      ]) {
        const { status, data } = await authorizedWith(unsigned)
        expect(status).toBe(PaymentSessionStatus.CAPTURED)
        expect(data).toMatchObject({ razorpay_payment_id: "pay_First01" })
      }
    })

    it("keeps nothing with the payment of what a browser sent", async () => {
      const { razorpay } = paidWith(payment())
      const signed = {
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: paymentSignature(ORDER_ID, PAYMENT_ID),
      }
      for (const client of [signed, { ...signed, razorpay_signature: "short" }]) {
        const result = await razorpay.authorizePayment({
          data: sessionData({ client }),
          context: CONTEXT,
        })
        expect(result.data).toEqual({
          ...sessionData(),
          razorpay_payment_id: PAYMENT_ID,
          status: "captured",
          method: "upi",
        })
      }
    })

    it("makes no payment of details that nobody signed, when Razorpay has none", async () => {
      const { razorpay } = paidWith()
      const client = { razorpay_payment_id: "pay_Browser01", razorpay_signature: "0".repeat(64) }
      const refused = await refusal(
        razorpay.authorizePayment({ data: sessionData({ client }), context: CONTEXT })
      )
      expect(refused.type).toBe(MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR)
    })

    it("cannot authorise while Razorpay cannot be read, so the completion fails, in Razorpay's words, and is retried", async () => {
      const { razorpay } = provider({
        order: ours,
        orderPayments: async () => {
          throw new RazorpayError("unavailable", "Razorpay is unavailable (orderPayments)")
        },
      })
      // A Medusa error, which Medusa's authorisation step passes on as it is;
      // any other error it logs and replaces with "Payment authorization
      // failed", and settle's report would lose the cause (ADR-123).
      const refusal = razorpay.authorizePayment({ data: sessionData(), context: CONTEXT })
      await expect(refusal).rejects.toThrow(MedusaError)
      await expect(refusal).rejects.toThrow("Razorpay is unavailable (orderPayments)")
    })

    it("cannot authorise a session that names no Razorpay order", async () => {
      const { razorpay, calls } = provider()
      const refused = await refusal(
        razorpay.authorizePayment({
          data: sessionData({ razorpay_order_id: undefined }),
          context: CONTEXT,
        })
      )
      expect(refused.type).toBe(MedusaError.Types.INVALID_DATA)
      expect(calls).toEqual([])
    })
  })

  describe("the store's own case", () => {
    it("refuses a Razorpay order that another session made, whatever its payments", async () => {
      const { razorpay } = provider({
        order: async () => order({ notes: { medusa_session_id: "payses_01ANOTHERSESSION" } }),
        orderPayments: async () => [payment()],
      })
      for (const context of [CONTEXT, undefined]) {
        const refused = await refusal(razorpay.authorizePayment({ data: sessionData(), context }))
        expect(refused.type).toBe(MedusaError.Types.INVALID_DATA)
        expect(refused.message).toBe("This order is of another session.")
      }
    })
  })

  describe("capturing", () => {
    // The payment's data as Medusa keeps it after the authorisation.
    const authorizedData = () =>
      sessionData({ razorpay_payment_id: PAYMENT_ID, status: "authorized", method: "upi" })

    it("does not capture an already captured payment twice: auto-capture got there first", async () => {
      const { razorpay, calls } = provider({ payment: async () => payment() })
      const result = await razorpay.capturePayment({ data: authorizedData() })

      expect(result.data).toMatchObject({ razorpay_payment_id: PAYMENT_ID, status: "captured" })
      expect(calls.map((call) => call.name)).toEqual(["payment"])
    })

    it("captures an authorized payment once, with the amount and currency Razorpay verified", async () => {
      const { razorpay, calls } = provider({
        payment: async () => payment({ status: "authorized" }),
        capture: async () => payment(),
      })
      const result = await razorpay.capturePayment({ data: authorizedData() })

      expect(result.data).toMatchObject({ status: "captured" })
      expect(calls).toEqual([
        { name: "payment", args: [PAYMENT_ID] },
        { name: "capture", args: [PAYMENT_ID, 290000, "INR"] },
      ])
    })

    it("treats a capture that lost the race to auto-capture as captured, after reading the payment again", async () => {
      let reads = 0
      const { razorpay, calls } = provider({
        payment: async () => {
          reads += 1
          return payment(reads === 1 ? { status: "authorized" } : {})
        },
        capture: async () => {
          throw new RazorpayError(
            "refused",
            "Razorpay refused the request (capture): This payment has already been captured"
          )
        },
      })
      const result = await razorpay.capturePayment({ data: authorizedData() })

      expect(result.data).toMatchObject({ status: "captured" })
      expect(calls.map((call) => call.name)).toEqual(["payment", "capture", "payment"])
    })

    it("passes on a capture failure that the second read does not explain", async () => {
      const { razorpay } = provider({
        payment: async () => payment({ status: "authorized" }),
        capture: async () => {
          throw new RazorpayError("unavailable", "Razorpay is unavailable (capture)")
        },
      })
      await expect(razorpay.capturePayment({ data: authorizedData() })).rejects.toThrow(
        /unavailable/
      )
    })

    it("refuses to capture a payment of another order, or one that failed", async () => {
      const other = provider({ payment: async () => payment({ order_id: "order_Other01" }) })
      expect(
        (await refusal(other.razorpay.capturePayment({ data: authorizedData() }))).message
      ).toMatch(/does not belong to this order/)

      const failed = provider({ payment: async () => payment({ status: "failed" }) })
      const refused = await refusal(failed.razorpay.capturePayment({ data: authorizedData() }))
      expect(refused.type).toBe(MedusaError.Types.NOT_ALLOWED)
      expect(refused.message).toMatch(/failed/)
    })
  })

  describe("refunding", () => {
    // The captured payment's data, and the refund Medusa has recorded: the
    // payment module passes the refund's id as the idempotency key.
    const capturedData = () =>
      sessionData({ razorpay_payment_id: PAYMENT_ID, status: "captured", method: "upi" })
    const refundOf = (
      razorpay: RazorpayPaymentProviderService,
      amount: number | string,
      refundId: string | null = "ref_01REFUND",
      data: Record<string, unknown> = capturedData()
    ) =>
      razorpay.refundPayment({
        amount,
        data,
        ...(refundId ? { context: { idempotency_key: refundId } } : {}),
      })
    const refund = (overrides: Partial<RazorpayRefund> = {}): RazorpayRefund => ({
      id: "rfnd_Test01",
      payment_id: PAYMENT_ID,
      amount: 50000,
      receipt: "ref_01REFUND",
      status: "pending",
      utr_or_arn: null,
      ...overrides,
    })

    it("refunds under a receipt unique to the refund, at normal speed, and records Razorpay's answer", async () => {
      const { razorpay, calls } = provider({
        paymentRefunds: async () => [],
        refund: async () => refund({ status: "processed", utr_or_arn: "74836215403928" }),
      })
      const result = await refundOf(razorpay, "500")

      expect(calls).toEqual([
        { name: "paymentRefunds", args: [PAYMENT_ID] },
        {
          name: "refund",
          args: [
            PAYMENT_ID,
            {
              amount: 50000,
              receipt: "ref_01REFUND",
              speed: "normal",
              notes: {},
            },
          ],
        },
      ])
      expect(result.data).toEqual({
        ...capturedData(),
        refunds: [
          {
            refund_id: "rfnd_Test01",
            receipt: "ref_01REFUND",
            amount: 50000,
            status: "processed",
            utr_or_arn: "74836215403928",
          },
        ],
      })
    })

    // The store's own case (ADR 0199): the note is the one that Medusa's workflow writes.
    it.each([
      ["optimum", "for a payment that made no order", "Refunded due to cart completion failure"],
      ["normal", "for an order's, whatever the operator noted", "Broken on the way"],
    ])("goes at %s speed %s", async (speed, _, note) => {
      const { razorpay, calls } = provider(
        { paymentRefunds: async () => [], refund: async () => refund() },
        [HELD],
        [{ id: "ref_01REFUND", note }]
      )
      await refundOf(razorpay, "500")
      expect(calls.at(-1)).toMatchObject({ name: "refund", args: [PAYMENT_ID, { speed }] })
    })

    it("records when Razorpay made it, by Razorpay's own clock", async () => {
      const { razorpay } = provider({
        paymentRefunds: async () => [],
        refund: async () => refund({ created_at: 1_790_000_060 }),
      })
      const { data } = await refundOf(razorpay, "500")
      expect(data!.refunds).toEqual([expect.objectContaining({ created_at: 1_790_000_060 })])
    })

    it("does not refund twice under one receipt: a retry records the refund Razorpay already made", async () => {
      const earlier = {
        refund_id: "rfnd_Earlier01",
        receipt: "ref_01EARLIER",
        amount: 10000,
        status: "processed",
        utr_or_arn: null,
      }
      const { razorpay, calls } = provider({
        paymentRefunds: async () => [
          refund({ id: "rfnd_Earlier01", receipt: "ref_01EARLIER" }),
          refund(),
        ],
      })
      const result = await refundOf(razorpay, 500, "ref_01REFUND", {
        ...capturedData(),
        refunds: [earlier],
      })

      expect(calls.map((call) => call.name)).toEqual(["paymentRefunds"])
      expect(result.data?.refunds).toEqual([
        earlier,
        expect.objectContaining({ refund_id: "rfnd_Test01", receipt: "ref_01REFUND" }),
      ])
    })

    it("cannot report a refund of a payment it cannot name, or one Medusa did not record", async () => {
      const { razorpay, calls } = provider()
      const withoutPayment = await refusal(refundOf(razorpay, 500, "ref_01REFUND", sessionData()))
      expect(withoutPayment.message).toMatch(/payment id/)
      await expect(refundOf(razorpay, 500, null)).rejects.toThrow(/refund/)
      expect(calls).toEqual([])
    })

    it("passes Razorpay's refusal on, so Medusa keeps no refund that did not happen", async () => {
      const { razorpay } = provider({
        paymentRefunds: async () => [],
        refund: async () => {
          throw new RazorpayError(
            "refused",
            "Razorpay refused the request (refund): The refund amount provided is greater than amount captured"
          )
        },
      })
      await expect(refundOf(razorpay, 5000)).rejects.toThrow(/greater than amount captured/)
    })
  })

  // The store's own cases (ADR 0191): Razorpay holds a refund that the store may know nothing of.
  describe("refunding beside a refund that Razorpay holds already", () => {
    const data = sessionData({ razorpay_payment_id: PAYMENT_ID, status: "captured", method: "upi" })
    const held = (over: Partial<RazorpayRefund> = {}): RazorpayRefund => ({
      ...{ id: "rfnd_Lost01", payment_id: PAYMENT_ID, amount: 50000, receipt: "ref_01LOST" },
      ...{ status: "processed", utr_or_arn: null },
      ...over,
    })
    type Row = { id: string; idempotency_key: string | null; status: string }
    /** The provider beside these rows of refunds, and a Razorpay that holds this one. */
    function beside(
      rows: Row[],
      refund: RazorpayRefund,
      answer = async () => made,
      recorded: object[] = []
    ) {
      const { client, calls } = scripted({ paymentRefunds: async () => [refund], refund: answer })
      const refundService = {
        // As Medusa's own service reads them, one that was refused left out.
        list: async ({
          $or: [ids, keys],
        }: {
          $or: [{ id: string[] }, { idempotency_key: string[] }]
        }) =>
          rows.filter(
            ({ id, idempotency_key }) =>
              ids.id.includes(id) || keys.idempotency_key.includes(String(idempotency_key))
          ),
      }
      const account = {
        ...{ api: client, keyId: "rzp_test_unitKey", keySecret: KEY_SECRET },
        webhookSecret: WEBHOOK_SECRET,
      }
      const razorpay = new RazorpayPaymentProviderService({ refundService }, {}, account)
      const ask = (idempotency_key: string) =>
        razorpay.refundPayment({
          amount: 500,
          data: { ...data, refunds: recorded },
          context: { idempotency_key },
        })
      const sent = () => calls.filter(({ name }) => name === "refund").length
      return { ask, sent }
    }
    const made = held({ id: "rfnd_New01", receipt: "ref_01NEW", status: "pending" })

    it("sends nothing while the store has no row of it, whoever asks, and says which refund it is", async () => {
      const { ask, sent } = beside([], held())
      const why = await refusal(ask("ref_01NEW"))
      expect([why.type, why.code]).toEqual([MedusaError.Types.NOT_ALLOWED, "refund_unrecorded"])
      expect(why.message).toContain("rfnd_Lost01")
      expect(sent()).toBe(0)
    })

    it("sends the next one once the store has a row of it, by its id, by its key, under a numbered receipt or taken from the dashboard", async () => {
      const row = (id: string, idempotency_key: string | null = null) => [
        { id, idempotency_key, status: "succeeded" },
      ]
      for (const [rows, refund] of [
        [row("ref_01LOST"), held()],
        [row("ref_01OTHER", "ref_01LOST"), held()],
        [row("ref_01LOST"), held({ receipt: "ref_01LOST_2" })],
        [row("ref_01OTHER", "rfnd_Lost01"), held({ receipt: null })],
        [[], held({ status: "failed" })],
      ] as const) {
        const { ask, sent } = beside([...rows], refund)
        expect((await ask("ref_01NEW")).data?.refunds).toEqual([
          expect.objectContaining({ refund_id: "rfnd_New01", receipt: "ref_01NEW" }),
        ])
        expect(sent()).toBe(1)
      }
    })

    it("sends the next one beside the dashboard's refund that the payment's data has in place of a failed one, while its row stands", async () => {
      const inPlace = {
        ...{ refund_id: "rfnd_Lost01", receipt: "ref_01FAILED", amount: 50000 },
        ...{ status: "processed", utr_or_arn: null },
      }
      const byHand = held({ receipt: null })
      const rows = [{ id: "ref_01FAILED", idempotency_key: null, status: "succeeded" }]
      const { ask, sent } = beside(rows, byHand, async () => made, [inPlace])
      expect((await ask("ref_01NEW")).data?.refunds).toEqual([
        inPlace,
        expect.objectContaining({ refund_id: "rfnd_New01", receipt: "ref_01NEW" }),
      ])
      expect(sent()).toBe(1)

      const alone = beside([], byHand, async () => made, [inPlace])
      expect((await refusal(alone.ask("ref_01NEW"))).code).toBe("refund_unrecorded")
      expect(alone.sent()).toBe(0)
    })

    it("records a refund of Razorpay's dashboard by its id, and never makes one for an id that isn't there", async () => {
      const { ask, sent } = beside([], held({ receipt: null }))
      expect((await ask("rfnd_Lost01")).data?.refunds).toEqual([
        expect.objectContaining({ refund_id: "rfnd_Lost01", receipt: "rfnd_Lost01" }),
      ])
      expect((await refusal(ask("rfnd_Gone01"))).code).toBe("refund_refused")
      expect(sent()).toBe(0)
    })

    it("records what it was asked to write down of one, which can be a part of what the dashboard gave back", async () => {
      // ₹1,598 went back, ₹1,098 of it in place of a refund that failed. This is the rest.
      const { ask } = beside([], held({ receipt: null, amount: 159_800 }))
      expect((await ask("rfnd_Lost01")).data?.refunds).toEqual([
        expect.objectContaining({ refund_id: "rfnd_Lost01", amount: 50_000 }),
      ])
    })

    it("sends nothing again under the receipt of one that the payment's data has as failed: it is taken as it is", async () => {
      const failed = {
        ...{ refund_id: "rfnd_Lost01", receipt: "ref_01LOST", amount: 50000 },
        ...{ status: "failed", utr_or_arn: null },
      }
      const refund = held({ status: "failed" })
      const { ask, sent } = beside([], refund, async () => made, [failed])
      expect((await ask("ref_01LOST")).data?.refunds).toEqual([failed])
      expect(sent()).toBe(0)
      // Another refund goes beside it.
      expect((await ask("ref_01NEW")).data?.refunds).toHaveLength(2)
      expect(sent()).toBe(1)
    })

    it("tells by its code a refund that nobody answered for from one that Razorpay refused, or failed at once", async () => {
      const known = [{ id: "ref_01LOST", idempotency_key: null, status: "succeeded" }]
      const failing = (error: RazorpayError) => async (): Promise<RazorpayRefund> => {
        throw error
      }
      const away = failing(new RazorpayError("unavailable", "Razorpay is unavailable (refund)"))
      expect((await refusal(beside(known, held(), away).ask("ref_01NEW"))).code).toBe(
        "refund_unanswered"
      )
      const no = failing(new RazorpayError("refused", "not enough balance"))
      expect((await refusal(beside(known, held(), no).ask("ref_01NEW"))).code).toBe(
        "refund_refused"
      )
      const bounced = async () => ({ ...made, status: "failed" as const })
      expect((await refusal(beside(known, held(), bounced).ask("ref_01NEW"))).code).toBe(
        "refund_refused"
      )
    })
  })

  describe("what Medusa calls around a payment", () => {
    // The store's own case (ADR 0168): an order counts only the payments of the attempt that made it.
    it("keeps the attempt that took a payment in its data, through the authorisation, the capture and a refund", async () => {
      const { razorpay } = provider({
        order: async () => order({ notes: { medusa_session_id: SESSION_ID } }),
        orderPayments: async () => [payment({ status: "authorized" })],
        payment: async () => payment(),
        paymentRefunds: async () => [
          {
            ...{ id: "rfnd_Test01", payment_id: PAYMENT_ID, amount: 50000 },
            ...{ receipt: "ref_01REFUND", status: "processed", utr_or_arn: null },
          },
        ],
      })
      // The start's own fields, which Medusa keeps in the session beside what the provider answered.
      const started = sessionData({ attempt_id: ATTEMPT_ID, cart_id: CART_ID, session_id: "x" })
      const { data } = await razorpay.authorizePayment({ data: started, context: CONTEXT })
      expect(data).toMatchObject({ attempt_id: ATTEMPT_ID })
      const captured = await razorpay.capturePayment({ data })
      const context = { idempotency_key: "ref_01REFUND" }
      const refunded = await razorpay.refundPayment({ amount: 500, data: captured.data, context })
      expect(refunded.data).toMatchObject({ attempt_id: ATTEMPT_ID, status: "captured" })
    })

    it("cancels and deletes without calling Razorpay: an unpaid order expires, and Razorpay voids an uncaptured payment itself", async () => {
      const { razorpay, calls } = provider()
      expect(await razorpay.cancelPayment({ data: sessionData() })).toEqual({ data: sessionData() })
      expect(await razorpay.deletePayment({ data: sessionData() })).toEqual({ data: sessionData() })
      expect(calls).toEqual([])
    })

    it("keeps the session's order while its amount stands, and refuses to move the amount of a Razorpay order", async () => {
      const { razorpay, calls } = provider()
      expect(
        await razorpay.updatePayment({
          amount: 2900,
          currency_code: "inr",
          data: sessionData({ razorpay_payment_id: PAYMENT_ID }),
        })
      ).toEqual({ data: sessionData({ razorpay_payment_id: PAYMENT_ID }) })

      const moved = await refusal(
        razorpay.updatePayment({ amount: 3100, currency_code: "inr", data: sessionData() })
      )
      expect(moved.type).toBe(MedusaError.Types.NOT_ALLOWED)
      expect(calls).toEqual([])
    })

    it("reads a payment back from Razorpay, and answers the session's status from the order's payments", async () => {
      const { razorpay } = provider({
        payment: async () => payment(),
        orderPayments: async () => [payment({ status: "authorized" })],
      })
      expect(
        await razorpay.retrievePayment({ data: sessionData({ razorpay_payment_id: PAYMENT_ID }) })
      ).toMatchObject({ razorpay_payment_id: PAYMENT_ID, status: "captured" })
      expect(await razorpay.retrievePayment({ data: sessionData() })).toEqual(sessionData())
      expect(await razorpay.getPaymentStatus({ data: sessionData() })).toMatchObject({
        status: PaymentSessionStatus.AUTHORIZED,
      })

      const unpaid = provider({ orderPayments: async () => [payment({ status: "failed" })] })
      expect(await unpaid.razorpay.getPaymentStatus({ data: sessionData() })).toMatchObject({
        status: PaymentSessionStatus.PENDING,
      })
    })
  })

  describe("the webhook", () => {
    // A delivery as Razorpay sends it: the event, its JSON body exactly as
    // signed, and the signature header over those bytes.
    const paymentEntity = (overrides: Record<string, unknown> = {}) => ({
      id: PAYMENT_ID,
      entity: "payment",
      amount: 290000,
      currency: "INR",
      status: "captured",
      order_id: ORDER_ID,
      method: "upi",
      email: "asha@example.com",
      contact: "+919812345678",
      notes: [],
      created_at: 1_790_000_060,
      ...overrides,
    })
    const orderEntity = {
      id: ORDER_ID,
      entity: "order",
      amount: 290000,
      amount_paid: 290000,
      currency: "INR",
      receipt: ATTEMPT_ID,
      status: "paid",
      notes: { attempt_id: ATTEMPT_ID, cart_id: CART_ID, medusa_session_id: SESSION_ID },
    }
    const eventBody = (event: string, payload: Record<string, unknown>) =>
      JSON.stringify({
        entity: "event",
        account_id: "acc_TestAccount01",
        event,
        contains: Object.keys(payload),
        payload,
        created_at: 1_790_000_061,
      })
    const sign = (body: string, secret = WEBHOOK_SECRET) =>
      createHmac("sha256", secret).update(body).digest("hex")
    const delivery = (body: string, signature: string | null = sign(body)) => ({
      data: JSON.parse(body) as Record<string, unknown>,
      rawData: Buffer.from(body),
      headers: signature === null ? {} : { "x-razorpay-signature": signature },
    })
    const orderPaid = eventBody("order.paid", {
      payment: { entity: paymentEntity() },
      order: { entity: orderEntity },
    })

    it("reports a paid order as authorized for the session in the order's notes, so Medusa moves no money before the hook", async () => {
      const { razorpay, calls } = provider()
      expect(await razorpay.getWebhookActionAndData(delivery(orderPaid))).toEqual({
        action: PaymentActions.AUTHORIZED,
        data: { session_id: SESSION_ID, amount: 2900 },
      })
      expect(calls).toEqual([])
    })

    it("reports a captured or authorized payment as authorized too, with the session from the payment's notes", async () => {
      const { razorpay } = provider()
      for (const [event, status] of [
        ["payment.captured", "captured"],
        ["payment.authorized", "authorized"],
      ] as const) {
        const body = eventBody(event, {
          payment: {
            entity: paymentEntity({ status, notes: { medusa_session_id: SESSION_ID } }),
          },
        })
        expect(await razorpay.getWebhookActionAndData(delivery(body))).toEqual({
          action: PaymentActions.AUTHORIZED,
          data: { session_id: SESSION_ID, amount: 2900 },
        })
      }
    })

    it("leaves a failed payment to the reconciler, and every event it cannot tie to a session alone", async () => {
      const { razorpay } = provider()
      const failed = eventBody("payment.failed", {
        payment: {
          entity: paymentEntity({ status: "failed", notes: { medusa_session_id: SESSION_ID } }),
        },
      })
      const withoutSession = eventBody("payment.captured", { payment: { entity: paymentEntity() } })
      const refund = eventBody("refund.processed", {
        refund: { entity: { id: "rfnd_Test01", payment_id: PAYMENT_ID } },
        payment: { entity: paymentEntity({ notes: { medusa_session_id: SESSION_ID } }) },
      })
      for (const body of [failed, withoutSession, refund]) {
        expect(await razorpay.getWebhookActionAndData(delivery(body))).toEqual({
          action: PaymentActions.NOT_SUPPORTED,
        })
      }
    })

    it("refuses a delivery whose signature is missing, forged, made with another secret or over other bytes", async () => {
      const { razorpay } = provider()
      const reformatted = JSON.stringify(JSON.parse(orderPaid), null, 2)
      const forgeries = [
        delivery(orderPaid, null),
        delivery(orderPaid, ""),
        delivery(orderPaid, "0".repeat(64)),
        delivery(orderPaid, sign(orderPaid, "another-webhook-secret")),
        // The same event re-serialised: the signature is over the raw bytes.
        { ...delivery(reformatted), headers: { "x-razorpay-signature": sign(orderPaid) } },
        // A body Medusa parsed but whose raw bytes it did not keep.
        { ...delivery(orderPaid), rawData: undefined },
      ]
      for (const forged of forgeries) {
        const refused = await refusal(
          razorpay.getWebhookActionAndData(
            forged as Parameters<typeof razorpay.getWebhookActionAndData>[0]
          )
        )
        expect(refused.type).toBe(MedusaError.Types.INVALID_DATA)
        expect(refused.message).toBe("Invalid Razorpay webhook signature")
      }
    })

    it("leaves alone a delivery whose session is gone, is another provider's, or holds another order", async () => {
      for (const sessions of [
        [],
        [{ ...HELD, provider_id: "pp_cod_cod" }],
        [{ ...HELD, data: { razorpay_order_id: "order_Other01" } }],
      ]) {
        const { razorpay, calls } = provider({}, sessions)
        expect(await razorpay.getWebhookActionAndData(delivery(orderPaid))).toEqual({
          action: PaymentActions.NOT_SUPPORTED,
        })
        expect(calls).toEqual([])
      }
    })

    it("verifies the raw body the event bus hands back as text, as well as the request's bytes", async () => {
      const { razorpay } = provider()
      expect(
        await razorpay.getWebhookActionAndData({ ...delivery(orderPaid), rawData: orderPaid })
      ).toMatchObject({ action: PaymentActions.AUTHORIZED })
    })
  })
})
