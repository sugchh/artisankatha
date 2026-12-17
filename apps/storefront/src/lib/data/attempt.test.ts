import { FetchError } from "@medusajs/js-sdk"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { READ_DEADLINE_MS, clientIpHeaders } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"

import {
  confirmAttempt,
  // @ts-expect-error slice 61: the payment-confirming page reads the attempt
  readAttempt,
  startAttempt,
} from "./attempt"

// The attempt routes as the storefront server calls them (04 D.3, D.5;
// ADR-118): the caller's cart under its header, the edge's address, the
// Turnstile token on a placement, Checkout's fields on a confirm, and no
// cart header for the return handler's confirm. The read carries the
// request wrapper's deadline (ADR-99, #363); the two writes carry none.
//
// The old store's attempt.test.ts. Its changes: a cart says whose it is by the shopper's own session,
// with no cart header (ADR 0098), so each call carries the session's header; the start's body names
// the total the page showed (ADR 0100); and a path takes Medusa's ids alone (ADR 0034).

vi.mock("server-only", () => ({}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  clientIpHeaders: vi.fn(async () => ({ "x-ak-client-ip": "10.1.2.3" })),
}))

const fetchStore = vi.fn()

const CART = "cart_01JDRYAZQ4H5NB6V2W3X4Y5Z6A"
const ATTEMPT = "pa_01JDRYAZQ4H5NB6V2W3X4Y5Z6B"
const as = { authorization: "Bearer a-token" }

const attempt = {
  attempt_id: ATTEMPT,
  provider: "razorpay",
  status: "active",
  end_reason: null,
  expires_at: "2026-10-03T09:12:00.000Z",
  amount_paise: 134_900,
  late: false,
  razorpay: {
    key_id: "rzp_test_x",
    order_id: "order_1",
    amount: 134_900,
    currency: "INR",
  },
  order: null,
}

beforeEach(() => {
  fetchStore.mockReset()
  vi.mocked(medusa).mockReturnValue({ client: { fetch: fetchStore } } as never)
  vi.mocked(clientIpHeaders).mockClear()
  fetchStore.mockResolvedValue(attempt)
})

describe("startAttempt", () => {
  it("posts the provider to the cart's attempt route with the cart and the address headers", async () => {
    const body = { provider: "razorpay", total_paise: 134_900 } as const
    expect(await startAttempt(CART, body, as)).toEqual(attempt)
    expect(fetchStore).toHaveBeenCalledWith(`/store/carts/${CART}/payment-attempts`, {
      method: "POST",
      body: { provider: "razorpay", total_paise: 134_900 },
      headers: { "x-ak-client-ip": "10.1.2.3", authorization: "Bearer a-token" },
    })
  })

  it("carries the Turnstile token on a cash-on-delivery placement", async () => {
    const body = { provider: "cod", total_paise: 134_900 } as const
    await startAttempt(CART, body, as, "XXXX.DUMMY.TOKEN.XXXX")
    expect(fetchStore).toHaveBeenCalledWith(`/store/carts/${CART}/payment-attempts`, {
      method: "POST",
      body: { provider: "cod", total_paise: 134_900 },
      headers: {
        "x-ak-client-ip": "10.1.2.3",
        authorization: "Bearer a-token",
        "x-turnstile-token": "XXXX.DUMMY.TOKEN.XXXX",
      },
    })
  })

  it("refuses an answer off the contract", async () => {
    fetchStore.mockResolvedValue({ ...attempt, amount_paise: 1349.5 })
    await expect(
      startAttempt(CART, { provider: "razorpay", total_paise: 134_900 }, as)
    ).rejects.toThrow()
  })
})

describe("confirmAttempt", () => {
  const fields = {
    razorpay_order_id: "order_1",
    razorpay_payment_id: "pay_1",
    razorpay_signature: "ab12",
  }

  it("posts Checkout's fields from the shopper's own cart", async () => {
    await confirmAttempt(ATTEMPT, fields, as)
    expect(fetchStore).toHaveBeenCalledWith(`/store/payment-attempts/${ATTEMPT}/confirm`, {
      method: "POST",
      body: fields,
      headers: { "x-ak-client-ip": "10.1.2.3", authorization: "Bearer a-token" },
    })
  })

  it.skip("slice 60: posts the fields alone for the return handler, which has no cookie, and an empty body without fields", async () => {
    // @ts-expect-error slice 60: the return handler confirms with no session
    await confirmAttempt("pa_1", fields)
    expect(fetchStore).toHaveBeenLastCalledWith("/store/payment-attempts/pa_1/confirm", {
      method: "POST",
      body: fields,
      headers: { "x-ak-client-ip": "10.1.2.3" },
    })
    // @ts-expect-error slice 60: as above
    await confirmAttempt("pa/1", null, "cart_1")
    expect(fetchStore).toHaveBeenLastCalledWith("/store/payment-attempts/pa%2F1/confirm", {
      method: "POST",
      body: {},
      headers: { "x-ak-client-ip": "10.1.2.3", "x-ak-cart-id": "cart_1" },
    })
  })
})

describe("readAttempt", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.skip("slice 61: reads the attempt within the read deadline, with the cart and the address headers", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    expect(await readAttempt("pa/1", "cart_1")).toEqual(attempt)
    expect(fetchStore).toHaveBeenCalledWith("/store/payment-attempts/pa%2F1", {
      headers: { "x-ak-client-ip": "10.1.2.3", "x-ak-cart-id": "cart_1" },
      signal: expect.any(AbortSignal),
    })
    expect(timeout).toHaveBeenCalledWith(READ_DEADLINE_MS)
  })

  it.skip("slice 61: answers null for an attempt the backend does not serve to this cart", async () => {
    fetchStore.mockRejectedValue(new FetchError("Not Found", "Not Found", 404))
    expect(await readAttempt("pa_1", "cart_1")).toBeNull()
  })

  it.skip("slice 61: throws every other failure, the deadline's timeout included", async () => {
    const timedOut = new DOMException("The operation was aborted due to timeout", "TimeoutError")
    fetchStore.mockRejectedValueOnce(timedOut)
    await expect(readAttempt("pa_1", "cart_1")).rejects.toBe(timedOut)
    const down = new FetchError("Service Unavailable", "Service Unavailable", 503)
    fetchStore.mockRejectedValueOnce(down)
    await expect(readAttempt("pa_1", "cart_1")).rejects.toBe(down)
  })
})
