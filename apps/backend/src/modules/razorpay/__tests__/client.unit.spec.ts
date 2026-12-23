import { RazorpayError, createRazorpayClient } from "../client"

// The seam is the network (04 F.9): `fetch` is a scripted fake that records
// every request. Nothing here reaches the fakes service; the HTTP path to it
// is proved by integration-tests/http/razorpay.spec.ts.

const KEY_ID = "rzp_test_unitKey"
const KEY_SECRET = "s3cret-razorpay-key-secret"
const BASE_URL = "http://fakes.test/razorpay"

type Scripted = { status: number; body?: unknown; fail?: boolean }

function scriptedFetch(script: Scripted[]) {
  const requests: { url: string; init: RequestInit }[] = []
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(input), init: init ?? {} })
    const next = script.shift()
    if (!next) throw new Error(`unscripted request ${String(input)}`)
    if (next.fail) throw new TypeError(`fetch failed ${String(input)} ${KEY_SECRET}`)
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status,
      headers: { "content-type": "application/json" },
    })
  }
  return { fetch: fetch as unknown as typeof globalThis.fetch, requests }
}

function client(script: Scripted[]) {
  const { fetch, requests } = scriptedFetch(script)
  const warnings: string[] = []
  const api = createRazorpayClient({
    baseUrl: BASE_URL,
    keyId: KEY_ID,
    keySecret: KEY_SECRET,
    logger: { warn: (message: string) => warnings.push(message) } as never,
    fetch,
  })
  return { api, requests, warnings }
}

const paymentBody = (overrides: Record<string, unknown> = {}) => ({
  id: "pay_Test01",
  entity: "payment",
  amount: 149900,
  currency: "INR",
  status: "captured",
  order_id: "order_Test01",
  method: "upi",
  captured: true,
  email: "asha@example.com",
  contact: "+919812345678",
  vpa: "asha@okaxis",
  notes: [],
  created_at: 1_790_000_060,
  ...overrides,
})

const BASIC = `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64")}`

describe("the Razorpay client", () => {
  it("creates an order with basic authentication by the key, and reads it back", async () => {
    const { api, requests } = client([
      {
        status: 200,
        body: {
          id: "order_Test01",
          entity: "order",
          amount: 149900,
          amount_paid: 0,
          currency: "INR",
          receipt: "pa_01TEST",
          status: "created",
          notes: { attempt_id: "pa_01TEST" },
        },
      },
    ])
    const order = await api.createOrder({
      amount: 149900,
      currency: "INR",
      receipt: "pa_01TEST",
      notes: { attempt_id: "pa_01TEST" },
    })

    expect(order).toEqual({
      id: "order_Test01",
      amount: 149900,
      currency: "INR",
      receipt: "pa_01TEST",
      status: "created",
      notes: { attempt_id: "pa_01TEST" },
    })
    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe(`${BASE_URL}/orders`)
    expect(requests[0]!.init.method).toBe("POST")
    expect(requests[0]!.init.headers).toMatchObject({
      authorization: BASIC,
      "content-type": "application/json",
    })
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({
      amount: 149900,
      currency: "INR",
      receipt: "pa_01TEST",
      notes: { attempt_id: "pa_01TEST" },
    })
  })

  it("lists an order's payments in the order they were made, keeping nothing about the payer", async () => {
    const { api, requests } = client([
      {
        status: 200,
        body: {
          entity: "collection",
          count: 2,
          items: [
            paymentBody({ id: "pay_Later01", created_at: 1_790_000_120 }),
            paymentBody({
              id: "pay_Earlier01",
              status: "failed",
              created_at: 1_790_000_060,
              notes: { medusa_session_id: "payses_01" },
            }),
          ],
        },
      },
    ])
    const payments = await api.orderPayments("order_Test01")

    expect(requests[0]!.url).toBe(`${BASE_URL}/orders/order_Test01/payments`)
    expect(requests[0]!.init.method).toBe("GET")
    expect(payments).toEqual([
      {
        id: "pay_Earlier01",
        order_id: "order_Test01",
        amount: 149900,
        currency: "INR",
        status: "failed",
        method: "upi",
        created_at: 1_790_000_060,
        notes: { medusa_session_id: "payses_01" },
      },
      {
        id: "pay_Later01",
        order_id: "order_Test01",
        amount: 149900,
        currency: "INR",
        status: "captured",
        method: "upi",
        created_at: 1_790_000_120,
        notes: {},
      },
    ])
  })

  // The store's own (ADR 0169): the account's two lists, a page at a time, for compare-razorpay.
  it("reads a page of the account's payments and of its refunds, between two times and past what was read", async () => {
    const refund = {
      ...{ id: "rfnd_Test01", entity: "refund", payment_id: "pay_Test01", amount: 50_000 },
      ...{ status: "processed", receipt: null, created_at: 1_790_000_180, notes: [] },
    }
    const { api, requests } = client([
      { status: 200, body: { items: [paymentBody({ amount_refunded: 50_000 })] } },
      { status: 200, body: { items: [refund] } },
    ])
    const page = { from: 1_790_000_000, to: 1_790_003_600, skip: 200 }
    expect(await api.paymentsMade(page)).toMatchObject([
      { id: "pay_Test01", amount_refunded: 50_000 },
    ])
    expect(await api.refundsMade(page)).toEqual([
      {
        ...{ id: "rfnd_Test01", payment_id: "pay_Test01", amount: 50_000 },
        ...{ status: "processed", created_at: 1_790_000_180 },
      },
    ])
    const query = "from=1790000000&to=1790003600&count=100&skip=200"
    expect(requests.map(({ url }) => url)).toEqual([
      `${BASE_URL}/payments?${query}`,
      `${BASE_URL}/refunds?${query}`,
    ])
  })

  it("captures and refunds on the payment's paths, reading the bank's reference off the refund", async () => {
    const { api, requests } = client([
      { status: 200, body: paymentBody() },
      {
        status: 200,
        body: {
          id: "rfnd_Test01",
          entity: "refund",
          amount: 149900,
          currency: "INR",
          payment_id: "pay_Test01",
          receipt: "late_pa_01TEST",
          status: "processed",
          speed_processed: "instant",
          acquirer_data: { arn: null, rrn: "512345678901" },
        },
      },
      { status: 200, body: { entity: "collection", count: 0, items: [] } },
    ])
    expect(await api.capture("pay_Test01", 149900, "INR")).toMatchObject({ status: "captured" })
    const refund = await api.refund("pay_Test01", {
      amount: 149900,
      receipt: "late_pa_01TEST",
      speed: "optimum",
      notes: { attempt_id: "pa_01TEST" },
    })
    expect(refund).toEqual({
      id: "rfnd_Test01",
      payment_id: "pay_Test01",
      amount: 149900,
      receipt: "late_pa_01TEST",
      status: "processed",
      utr_or_arn: "512345678901",
    })
    expect(await api.paymentRefunds("pay_Test01")).toEqual([])

    expect(requests.map(({ url, init }) => `${init.method} ${url}`)).toEqual([
      `POST ${BASE_URL}/payments/pay_Test01/capture`,
      `POST ${BASE_URL}/payments/pay_Test01/refund`,
      `GET ${BASE_URL}/payments/pay_Test01/refunds`,
    ])
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({ amount: 149900, currency: "INR" })
    expect(JSON.parse(String(requests[1]!.init.body))).toEqual({
      amount: 149900,
      receipt: "late_pa_01TEST",
      speed: "optimum",
      notes: { attempt_id: "pa_01TEST" },
    })
  })

  it("retries a read once after a 5xx, a 429 or a failed attempt, then reports Razorpay unavailable", async () => {
    const recovered = client([{ status: 503 }, { status: 200, body: paymentBody() }])
    expect(await recovered.api.payment("pay_Test01")).toMatchObject({ id: "pay_Test01" })
    expect(recovered.requests).toHaveLength(2)

    const down = client([{ status: 429 }, { status: 0, fail: true }])
    const error = await down.api.payment("pay_Test01").catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(RazorpayError)
    expect((error as RazorpayError).kind).toBe("unavailable")
    expect(down.requests).toHaveLength(2)
  })

  it("never repeats a write: an order, a capture or a refund is not the same request twice", async () => {
    for (const write of [
      (api: ReturnType<typeof client>["api"]) =>
        api.createOrder({ amount: 149900, currency: "INR", receipt: "pa_01TEST", notes: {} }),
      (api: ReturnType<typeof client>["api"]) => api.capture("pay_Test01", 149900, "INR"),
      (api: ReturnType<typeof client>["api"]) =>
        api.refund("pay_Test01", {
          amount: 149900,
          receipt: "late_pa_01TEST",
          speed: "optimum",
          notes: {},
        }),
    ]) {
      const { api, requests } = client([{ status: 502 }])
      const error = await write(api).catch((thrown: unknown) => thrown)
      expect((error as RazorpayError).kind).toBe("unavailable")
      expect(requests).toHaveLength(1)
    }
  })

  it("reports Razorpay's refusal with its code and description", async () => {
    const { api } = client([
      {
        status: 400,
        body: {
          error: {
            code: "BAD_REQUEST_ERROR",
            description: "The refund amount provided is greater than amount captured",
            source: "business",
            step: "payment_initiation",
            reason: "input_validation_failed",
          },
        },
      },
    ])
    const error = (await api
      .refund("pay_Test01", { amount: 1, receipt: "r", speed: "optimum", notes: {} })
      .catch((thrown: unknown) => thrown)) as RazorpayError
    expect(error).toBeInstanceOf(RazorpayError)
    expect(error.kind).toBe("refused")
    expect(error.message).toMatch(/greater than amount captured/)
  })

  it("treats an answer in an unknown shape as an outage, not as a payment", async () => {
    const { api } = client([{ status: 200, body: { id: "pay_Test01", status: "mystery" } }])
    const error = (await api
      .payment("pay_Test01")
      .catch((thrown: unknown) => thrown)) as RazorpayError
    expect(error.kind).toBe("unavailable")
  })

  it("logs fixed labels only: never the key, the secret or the URL", async () => {
    const { api, warnings } = client([{ status: 0, fail: true }, { status: 503 }])
    await api.orderPayments("order_Test01").catch(() => undefined)
    expect(warnings.length).toBeGreaterThan(0)
    for (const line of warnings) {
      expect(line).toMatch(/^razorpay orderPayments /)
      expect(line).not.toContain(KEY_SECRET)
      expect(line).not.toContain(KEY_ID)
      expect(line).not.toContain("order_Test01")
      expect(line).not.toContain(BASE_URL)
    }
  })
})
